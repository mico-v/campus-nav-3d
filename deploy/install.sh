#!/usr/bin/env bash
# install.sh —— 一次性把 campus-nav 装到本机（root 执行）
#
#   sudo deploy/install.sh --app-dir /opt/campus-nav-3d --domain map.mioc.cc --upstream 127.0.0.1:18083
#   sudo deploy/install.sh --dry-run        # 只打印要做的事
#
# 做四件事：
#   1. 建 campus 用户与 DATA_DIR（属主 campus）
#   2. 用 deploy/env.example 生成 /etc/campus-nav.env（API_TOKEN 自动随机，已有则保留）
#   3. 渲染 campus-nav.service 到 /etc/systemd/system/ 并 enable
#   4. 渲染 Caddyfile 片段到 /etc/caddy/sites/campus-nav.caddy，并在 Caddyfile 里 import 一行
#
# 重复执行安全（幂等）：已有的 env / Caddyfile import 不会被覆盖或重复添加。
set -euo pipefail

APP_DIR=/opt/campus-nav-3d
DATA_DIR=/var/lib/campus-nav/data
DOMAIN=map.mioc.cc
UPSTREAM=127.0.0.1:18083
SERVICE_USER=campus
ENV_FILE=/etc/campus-nav.env
UNIT_DEST=/etc/systemd/system/campus-nav.service
CADDY_DIR=/etc/caddy/sites
CADDY_DEST="$CADDY_DIR/campus-nav.caddy"
CADDY_MAIN=/etc/caddy/Caddyfile
DRY_RUN=0

for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY_RUN=1 ;;
    --app-dir=*) APP_DIR="${arg#*=}" ;;
    --data-dir=*) DATA_DIR="${arg#*=}" ;;
    --domain=*) DOMAIN="${arg#*=}" ;;
    --upstream=*) UPSTREAM="${arg#*=}" ;;
    -h|--help) sed -n '2,20p' "$0"; exit 0 ;;
    *) echo "未知参数：$arg" >&2; exit 2 ;;
  esac
done

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

log() { printf '[install] %s\n' "$*"; }
run() { if [ "$DRY_RUN" = 1 ]; then printf '[dry-run] %s\n' "$*"; else "$@"; fi; }

[ "$DRY_RUN" = 1 ] || [ "$(id -u)" = 0 ] || { echo "install.sh 需要 root（或用 --dry-run 看步骤）" >&2; exit 1; }

# 1) 用户与数据目录
if id "$SERVICE_USER" >/dev/null 2>&1; then
  log "用户 $SERVICE_USER 已存在"
else
  log "创建系统用户 $SERVICE_USER"
  run useradd --system --home-dir "$APP_DIR" --shell /usr/sbin/nologin "$SERVICE_USER"
fi
run install -d -o "$SERVICE_USER" -g "$SERVICE_USER" -m 0750 "$DATA_DIR"

# 2) 环境变量文件（已有就保留，别把线上令牌覆盖掉）
if [ -f "$ENV_FILE" ]; then
  log "$ENV_FILE 已存在，保留（如需改配置请手工编辑）"
else
  log "生成 $ENV_FILE（API_TOKEN 随机）"
  if [ "$DRY_RUN" = 1 ]; then
    printf '[dry-run] install -m 0600 deploy/env.example %s（替换 API_TOKEN / DATA_DIR / DIST_DIR）\n' "$ENV_FILE"
  else
    TOKEN="$(openssl rand -hex 32)"
    sed -e "s|^API_TOKEN=.*|API_TOKEN=$TOKEN|" \
        -e "s|^DATA_DIR=.*|DATA_DIR=$DATA_DIR|" \
        -e "s|^DIST_DIR=.*|DIST_DIR=$APP_DIR/dist|" \
        -e "s|^SEED_DIR=.*|SEED_DIR=$APP_DIR/packs|" \
        -e "s|^CORS_ORIGIN=.*|CORS_ORIGIN=https://$DOMAIN|" \
        "$HERE/env.example" > "$ENV_FILE"
    chmod 0600 "$ENV_FILE"
    chown root:root "$ENV_FILE"
  fi
fi

# 3) systemd unit
log "渲染 $UNIT_DEST"
if [ "$DRY_RUN" = 1 ]; then
  printf '[dry-run] sed 替换 {{APP_DIR}}/{{DATA_DIR}} → %s\n' "$UNIT_DEST"
else
  sed -e "s|{{APP_DIR}}|$APP_DIR|g" -e "s|{{DATA_DIR}}|$DATA_DIR|g" \
      "$HERE/campus-nav.service.in" > "$UNIT_DEST"
  chmod 0644 "$UNIT_DEST"
  systemctl daemon-reload
  systemctl enable --now campus-nav
fi

# 4) Caddy 片段
log "渲染 $CADDY_DEST"
if [ "$DRY_RUN" = 1 ]; then
  printf '[dry-run] sed 替换 {{MAP_DOMAIN}}/{{API_UPSTREAM}}/{{APP_DIR}} → %s\n' "$CADDY_DEST"
else
  install -d "$CADDY_DIR"
  sed -e "s|{{MAP_DOMAIN}}|$DOMAIN|g" \
      -e "s|{{API_UPSTREAM}}|$UPSTREAM|g" \
      -e "s|{{APP_DIR}}|$APP_DIR|g" \
      "$HERE/Caddyfile.fragment" > "$CADDY_DEST"
  if [ -f "$CADDY_MAIN" ] && ! grep -q "sites/campus-nav.caddy" "$CADDY_MAIN"; then
    printf '\nimport %s\n' "$CADDY_DEST" >> "$CADDY_MAIN"
    log "已在 $CADDY_MAIN 追加 import"
  fi
  caddy validate --config "$CADDY_MAIN" --adapter caddyfile
  systemctl reload caddy
fi

log "完成。下一步：scripts/deploy.sh 发布第一版；验收 curl -I https://$DOMAIN/assets/<name>.js"
