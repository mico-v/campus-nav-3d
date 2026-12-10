#!/usr/bin/env bash
# campus-nav-3d 部署脚本：原子切换 dist + 健康检查 + 失败回滚
#
#   scripts/deploy.sh            # 全量：build → 发布 → 切换 → 健康检查（失败自动回滚）
#   scripts/deploy.sh --dry-run  # 干跑：只打印将执行的步骤与目标路径，不碰磁盘/服务
#   scripts/deploy.sh --skip-build   # 用已产出的 dist（CI 上先 build 过时用）
#
# 环境变量（都有默认值，和 deploy/README.md 一致）：
#   APP_DIR=/opt/campus-nav-3d     代码与发布根目录
#   DATA_DIR=/var/lib/campus-nav/data   数据目录（脚本不删除它）
#   RELEASES_KEEP=5                保留的历史 dist 份数
#   HEALTH_URL=http://127.0.0.1:18083/api/health
#   SERVICE=campus-nav             需要 systemctl restart 的单元名
#   SKIP_RESTART=1                 不重启服务（本机预演）
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/campus-nav-3d}"
DATA_DIR="${DATA_DIR:-/var/lib/campus-nav/data}"
RELEASES_KEEP="${RELEASES_KEEP:-5}"
HEALTH_URL="${HEALTH_URL:-http://127.0.0.1:18083/api/health}"
SERVICE="${SERVICE:-campus-nav}"
SKIP_RESTART="${SKIP_RESTART:-0}"
DRY_RUN=0
SKIP_BUILD=0

for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY_RUN=1 ;;
    --skip-build) SKIP_BUILD=1 ;;
    -h|--help) sed -n '2,20p' "$0"; exit 0 ;;
    *) echo "未知参数：$arg" >&2; exit 2 ;;
  esac
done

RELEASE_ID="$(date +%Y%m%d-%H%M%S)"
RELEASES_DIR="$APP_DIR/releases"
CURRENT_LINK="$APP_DIR/current"
NEW_RELEASE="$RELEASES_DIR/$RELEASE_ID"
PREV_TARGET=""

log() { printf '[deploy] %s\n' "$*"; }
fail() { printf '[deploy][FAIL] %s\n' "$*" >&2; exit 1; }
run() {
  if [ "$DRY_RUN" = 1 ]; then
    printf '[dry-run] %s\n' "$*"
  else
    "$@"
  fi
}

health_check() {
  # 最多等 30s（60 × 0.5s）；不要 sleep 大数字，靠重试次数控制
  local tries=0
  while [ "$tries" -lt 60 ]; do
    if curl -fsS --max-time 3 "$HEALTH_URL" >/dev/null 2>&1; then
      return 0
    fi
    tries=$((tries + 1))
    [ "$DRY_RUN" = 1 ] && return 0
    sleep 0.5
  done
  return 1
}

rollback() {
  log "健康检查失败，回滚到上一版"
  if [ -n "$PREV_TARGET" ] && [ -e "$PREV_TARGET" ]; then
    run ln -sfn "$PREV_TARGET" "$CURRENT_LINK.tmp"
    run mv -Tf "$CURRENT_LINK.tmp" "$CURRENT_LINK"
    if [ "$SKIP_RESTART" != 1 ]; then
      run systemctl restart "$SERVICE"
    fi
    if health_check; then
      log "已回滚到 $PREV_TARGET（服务恢复）"
    else
      log "回滚后仍不健康，需要人工介入：journalctl -u $SERVICE -n 100"
    fi
  else
    log "没有可回滚的历史版本，保留现场：journalctl -u $SERVICE -n 100"
  fi
  fail "部署失败（release=$RELEASE_ID）"
}

on_error() {
  local line=$?
  log "第 $line 行出错退出（release=$RELEASE_ID）"
  [ -d "$NEW_RELEASE" ] && log "半成品保留在 $NEW_RELEASE，确认后可删"
  exit "$line"
}
trap on_error ERR

log "APP_DIR=$APP_DIR RELEASE=$RELEASE_ID DRY_RUN=$DRY_RUN SKIP_BUILD=$SKIP_BUILD SKIP_RESTART=$SKIP_RESTART"

# 1) 构建
if [ "$SKIP_BUILD" = 0 ]; then
  log "构建：tsc + vite build"
  run npm run build
else
  log "跳过构建（--skip-build）"
fi

if [ ! -d dist ] && [ "$DRY_RUN" = 0 ]; then
  fail "找不到 dist/，构建可能没成功"
fi

# 2) 发布到 releases/<id>（整份拷贝，事后可整份回退）
log "发布产物 → $NEW_RELEASE"
run mkdir -p "$RELEASES_DIR"
if [ "$DRY_RUN" = 0 ]; then
  mkdir -p "$NEW_RELEASE"
  cp -a dist/. "$NEW_RELEASE"/
  printf '%s\n' "$RELEASE_ID" > "$NEW_RELEASE/RELEASE"
  # 记录点：dist 里必须有 index.html，否则切过去就是 404 站点
  [ -f "$NEW_RELEASE/index.html" ] || fail "产物缺 index.html，拒绝发布"
fi

# 3) 原子切换 current → 新版本（ln -sfn 到临时名再 mv -Tf，避免中间态）
if [ -L "$CURRENT_LINK" ]; then
  PREV_TARGET="$(readlink -f "$CURRENT_LINK")"
fi
log "切换 $CURRENT_LINK → $NEW_RELEASE（上一版：${PREV_TARGET:-无}）"
run ln -sfn "$NEW_RELEASE" "$CURRENT_LINK.tmp"
run mv -Tf "$CURRENT_LINK.tmp" "$CURRENT_LINK"
# 后端按 DIST_DIR 读产物；current 是稳定入口，换版只要换这个链接
run ln -sfn "$CURRENT_LINK" "$APP_DIR/dist"

# 4) 重启并健康检查
if [ "$SKIP_RESTART" = 1 ] && [ "$DRY_RUN" = 0 ]; then
  log "跳过服务重启与健康检查（SKIP_RESTART=1）"
else
  log "重启 $SERVICE"
  run systemctl restart "$SERVICE"
  if health_check; then
    log "健康检查通过：$HEALTH_URL"
  else
    [ "$DRY_RUN" = 1 ] || rollback
  fi
fi

# 5) 只保留最近 N 份
log "清理历史版本（保留 $RELEASES_KEEP 份）"
if [ "$DRY_RUN" = 0 ] && [ -d "$RELEASES_DIR" ]; then
  ls -1dt "$RELEASES_DIR"/*/ 2>/dev/null | tail -n +"$((RELEASES_KEEP + 1))" | while read -r old; do
    log "删除旧版本 $old"
    rm -rf "$old"
  done
fi

log "完成：release=$RELEASE_ID current=$(readlink -f "$CURRENT_LINK" 2>/dev/null || echo "$CURRENT_LINK")"
