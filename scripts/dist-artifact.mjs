#!/usr/bin/env node
// 构建产物（dist/）打包成 OCI 制品推到 CNB 制品库，或从制品库取回。
// 不依赖 oras / docker：只用 node 内置 fetch + 本机 tar，走 registry v2 API。
//
//   node scripts/dist-artifact.mjs push [distDir]        # 默认 dist/，tag 用提交短 sha + latest
//   node scripts/dist-artifact.mjs pull <tag> <outDir>   # 取回并解包
//   node scripts/dist-artifact.mjs tags                  # 列出已有 tag
//
// 环境变量：
//   CNB_TOKEN / CNB_TOKEN_USER_NAME  构建环境自动注入；本机缺省读 ~/.config/cnb/token
//   CNB_OCI_REGISTRY                 构建环境自动注入，缺省 oci.cnb.cool
//   CNB_REPO_SLUG_LOWERCASE          构建环境自动注入，缺省 mico-v/campus-nav-3d
//   ARTIFACT_NAME                    缺省 release

import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync, statSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const REGISTRY = (process.env.CNB_OCI_REGISTRY || 'oci.cnb.cool').replace(/^https?:\/\//, '');
const SLUG = process.env.CNB_REPO_SLUG_LOWERCASE || 'mico-v/campus-nav-3d';
const NAME = process.env.ARTIFACT_NAME || 'release';
const REPO = `${SLUG}/${NAME}`;
const USER = process.env.CNB_TOKEN_USER_NAME || 'cnb';
const TOKEN = process.env.CNB_TOKEN || readLocalToken();

const MT_MANIFEST = 'application/vnd.oci.image.manifest.v1+json';
const MT_LAYER = 'application/vnd.oci.image.layer.v1.tar+gzip';
// CNB 的 OCI 制品库只收白名单类型：空 config 会被判成 UNKNOWN 拒收，
// 所以声明自定义 artifactType + config mediaType（两者成对）。
const MT_CONFIG = 'application/vnd.mico.campusnav.dist.config.v1+json';
const ARTIFACT_TYPE = 'application/vnd.mico.campusnav.dist.v1+json';
const EMPTY = Buffer.from('{}');
const EMPTY_DIGEST = `sha256:${createHash('sha256').update(EMPTY).digest('hex')}`;

function readLocalToken() {
  const p = process.env.CNB_TOKEN_FILE || join(homedir(), '.config/cnb/token');
  try {
    return readFileSync(p, 'utf8').trim();
  } catch {
    throw new Error(`缺少 CNB_TOKEN，也读不到 ${p}`);
  }
}

function die(msg) {
  console.error(`[artifact] ${msg}`);
  process.exit(1);
}

// 用 basic auth 换 registry 的 bearer token（docker/distribution 标准流程）
async function bearer(scope) {
  const url = `https://${REGISTRY}/service/token?service=cnb-registry&scope=${encodeURIComponent(scope)}`;
  const r = await fetch(url, { headers: { authorization: `Basic ${Buffer.from(`${USER}:${TOKEN}`).toString('base64')}` } });
  if (!r.ok) die(`取 token 失败 HTTP ${r.status} ${await r.text()}`);
  const j = await r.json();
  if (!j.token) die('registry 没发 token');
  return j.token;
}

function sha256(buf) {
  return `sha256:${createHash('sha256').update(buf).digest('hex')}`;
}

function tarball(dir) {
  const out = join(mkdtempSync(join(tmpdir(), 'dist-push-')), 'dist.tar.gz');
  execFileSync('tar', ['-czf', out, '-C', dir, '.'], { stdio: 'inherit' });
  return out;
}

async function uploadBlob(auth, body, digest, label) {
  let r = await fetch(`https://${REGISTRY}/v2/${REPO}/blobs/uploads/`, { method: 'POST', headers: auth });
  if (!r.ok) die(`开启上传失败 HTTP ${r.status} ${await r.text()}`);
  const loc = new URL(r.headers.get('location'), `https://${REGISTRY}`).toString();
  const putUrl = `${loc}${loc.includes('?') ? '&' : '?'}digest=${encodeURIComponent(digest)}`;
  r = await fetch(putUrl, { method: 'PUT', headers: { ...auth, 'content-type': 'application/octet-stream' }, body });
  if (!r.ok) die(`上传${label}失败 HTTP ${r.status} ${await r.text()}`);
}

async function push(t) {
  const distDir = resolve(process.argv[3] || 'dist');
  try {
    statSync(join(distDir, 'index.html'));
  } catch {
    die(`${distDir} 里没有 index.html，先构建`);
  }
  const token = await bearer(`repository:${REPO}:pull,push`);
  const auth = { authorization: `Bearer ${token}` };

  const file = tarball(distDir);
  const body = readFileSync(file);
  const layerDigest = sha256(body);

  // 1) 上传层 + 空 config（registry v2 两段式上传：POST 拿 Location，再 PUT ?digest=）
  await uploadBlob(auth, body, layerDigest, '层');
  await uploadBlob(auth, EMPTY, EMPTY_DIGEST, 'config');

  // 2) 推 manifest
  const manifest = {
    schemaVersion: 2,
    mediaType: MT_MANIFEST,
    artifactType: ARTIFACT_TYPE,
    config: { mediaType: MT_CONFIG, digest: EMPTY_DIGEST, size: EMPTY.length },
    layers: [
      {
        mediaType: MT_LAYER,
        digest: layerDigest,
        size: body.length,
        annotations: { 'org.opencontainers.image.title': 'dist.tar.gz' },
      },
    ],
  };
  const tags = (process.env.ARTIFACT_TAGS || `${process.env.CNB_COMMIT_SHORT || ''},latest`)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  for (const tag of tags) {
    const res = await fetch(`https://${REGISTRY}/v2/${REPO}/manifests/${tag}`, {
      method: 'PUT',
      headers: { ...auth, 'content-type': MT_MANIFEST },
      body: JSON.stringify(manifest),
    });
    if (!res.ok) die(`推 manifest ${tag} 失败 HTTP ${res.status} ${await res.text()}`);
    console.log(`[artifact] pushed ${REGISTRY}/${REPO}:${tag} (${(body.length / 1024).toFixed(0)} KB)`);
  }
  rmSync(file, { force: true });
}

async function pull() {
  const tag = process.argv[3];
  const outDir = resolve(process.argv[4] || 'dist');
  if (!tag) die('用法：pull <tag> <outDir>');
  const token = await bearer(`repository:${REPO}:pull`);
  const auth = { authorization: `Bearer ${token}`, accept: `${MT_MANIFEST}, application/vnd.docker.distribution.manifest.v2+json` };
  const r = await fetch(`https://${REGISTRY}/v2/${REPO}/manifests/${tag}`, { headers: auth });
  if (r.status === 404) die(`制品不存在：${REPO}:${tag}`);
  if (!r.ok) die(`取 manifest 失败 HTTP ${r.status} ${await r.text()}`);
  const manifest = await r.json();
  const layer = (manifest.layers || []).find((l) => l.annotations?.['org.opencontainers.image.title']) || manifest.layers?.[0];
  if (!layer) die('manifest 里没有层');
  const blob = await fetch(`https://${REGISTRY}/v2/${REPO}/blobs/${layer.digest}`, { headers: { authorization: `Bearer ${token}` } });
  if (!blob.ok) die(`取层失败 HTTP ${blob.status}`);
  const buf = Buffer.from(await blob.arrayBuffer());
  const got = sha256(buf);
  if (got !== layer.digest) die(`层校验失败 ${got} != ${layer.digest}`);
  const tmp = join(mkdtempSync(join(tmpdir(), 'dist-pull-')), 'dist.tar.gz');
  writeFileSync(tmp, buf);
  mkdirSync(outDir, { recursive: true });
  execFileSync('tar', ['-xzf', tmp, '-C', outDir], { stdio: 'inherit' });
  rmSync(tmp, { force: true });
  console.log(`[artifact] pulled ${REPO}:${tag} -> ${outDir} (${(buf.length / 1024).toFixed(0)} KB, 校验通过)`);
}

async function listTags() {
  const token = await bearer(`repository:${REPO}:pull`);
  const r = await fetch(`https://${REGISTRY}/v2/${REPO}/tags/list`, { headers: { authorization: `Bearer ${token}` } });
  if (!r.ok) die(`列 tag 失败 HTTP ${r.status} ${await r.text()}`);
  console.log(await r.text());
}

const cmd = process.argv[2];
if (cmd === 'push') await push();
else if (cmd === 'pull') await pull();
else if (cmd === 'tags') await listTags();
else die('用法：dist-artifact.mjs push|pull|tags');
