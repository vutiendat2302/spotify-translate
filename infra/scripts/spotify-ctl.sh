#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="/home/vutienndat2302/Documents/spotify-translate"
ENV_FILE="$REPO_ROOT/.env"
MYSQL_CONTAINER="vsico-zalo-mysql"
API_SVC="spotify-translate-api"
WEB_SVC="spotify-translate-web"
TUNNEL_SVC="spotify-translate-cloudflared"

if [ -f "$ENV_FILE" ]; then
  set -a
  # shellcheck source=/dev/null
  source "$ENV_FILE"
  set +a
fi

MYSQL_CONTAINER="${MYSQL_CONTAINER:-vsico-zalo-mysql}"
API_PORT="${API_PORT:-4000}"
WEB_PORT="${WEB_PORT:-3200}"
PUBLIC_BASE_URL="${PUBLIC_BASE_URL:-https://spotify.vtdat.com}"
PUBLIC_BASE_URL="${PUBLIC_BASE_URL%/}"

check_http() {
  local label="$1"
  local url="$2"
  local timeout="$3"
  local code
  code="$(curl -sS -o /dev/null -w "%{http_code}" --max-time "$timeout" "$url" 2>/dev/null || true)"
  if [ -z "$code" ] || [ "$code" = "000" ]; then
    code="DOWN"
  fi
  printf "%-34s %s\n" "$label" "$code"
}

ensure_mysql() {
  if ! docker ps --format '{{.Names}}' | grep -qx "$MYSQL_CONTAINER"; then
    echo "Khởi động container MySQL ($MYSQL_CONTAINER)..."
    docker start "$MYSQL_CONTAINER" >/dev/null
    sleep 2
  fi
}

cmd="${1:-status}"
shift || true

case "$cmd" in
  on)
    DO_BUILD=0
    if [ "${1:-}" = "--build" ] \
      || [ ! -f "$REPO_ROOT/apps/web/.next/BUILD_ID" ] \
      || [ ! -f "$REPO_ROOT/apps/spicetify/dist/spotify-translate.js" ]; then
      DO_BUILD=1
    fi

    ensure_mysql

    if [ "$DO_BUILD" -eq 1 ]; then
      echo ">>> Build Spicetify Extension (API=$PUBLIC_BASE_URL)..."
      ST_API_BASE_URL="$PUBLIC_BASE_URL" npm --prefix "$REPO_ROOT" run build:spicetify
      echo ">>> Build Next.js Web Studio..."
      npm --prefix "$REPO_ROOT" run build:web
    fi

    systemctl --user daemon-reload
    systemctl --user enable --now "$API_SVC" "$WEB_SVC" "$TUNNEL_SVC"

    if [ "$DO_BUILD" -eq 1 ]; then
      systemctl --user restart "$API_SVC" "$WEB_SVC"
    fi

    echo "Đang chờ Backend & Web sẵn sàng..."
    for _ in $(seq 1 20); do
      if curl -fsS --max-time 2 "http://127.0.0.1:${API_PORT}/health" >/dev/null 2>&1 \
        && curl -fsS --max-time 2 "http://127.0.0.1:${WEB_PORT}/" >/dev/null 2>&1; then
        break
      fi
      sleep 1
    done

    for svc in "$API_SVC" "$WEB_SVC" "$TUNNEL_SVC"; do
      printf "%-34s %s\n" "$svc" "$(systemctl --user is-active "$svc" 2>/dev/null || true)"
    done
    echo ""
    echo "Local API: http://127.0.0.1:${API_PORT}/health"
    echo "Local Web: http://127.0.0.1:${WEB_PORT}"
    echo "Live URL:  ${PUBLIC_BASE_URL}"
    ;;

  off)
    systemctl --user stop "$TUNNEL_SVC" "$WEB_SVC" "$API_SVC" 2>/dev/null || true
    systemctl --user disable "$TUNNEL_SVC" "$WEB_SVC" "$API_SVC" 2>/dev/null || true

    for svc in "$API_SVC" "$WEB_SVC" "$TUNNEL_SVC"; do
      printf "%-34s %s\n" "$svc" "$(systemctl --user is-active "$svc" 2>/dev/null || true)"
    done
    echo "Spotify Translate API, Web & Cloudflare Tunnel đã dừng (giữ nguyên MySQL $MYSQL_CONTAINER)."
    ;;

  restart)
    ensure_mysql
    systemctl --user restart "$API_SVC" "$WEB_SVC" "$TUNNEL_SVC"
    sleep 2
    for svc in "$API_SVC" "$WEB_SVC" "$TUNNEL_SVC"; do
      printf "%-34s %s\n" "$svc" "$(systemctl --user is-active "$svc" 2>/dev/null || true)"
    done
    ;;

  status)
    echo "=== Spotify Translate Server Status ==="
    mysql_state="$(docker inspect -f '{{.State.Status}}' "$MYSQL_CONTAINER" 2>/dev/null || echo 'missing')"
    printf "%-34s %s\n" "docker:$MYSQL_CONTAINER" "$mysql_state"
    for svc in "$API_SVC" "$WEB_SVC" "$TUNNEL_SVC"; do
      state="$(systemctl --user is-active "$svc" 2>/dev/null || true)"
      printf "%-34s %s\n" "$svc" "$state"
    done
    echo ""
    check_http "http://127.0.0.1:${API_PORT}/health" "http://127.0.0.1:${API_PORT}/health" 3
    check_http "http://127.0.0.1:${WEB_PORT}/" "http://127.0.0.1:${WEB_PORT}/" 3
    check_http "${PUBLIC_BASE_URL}/health" "${PUBLIC_BASE_URL}/health" 6
    check_http "${PUBLIC_BASE_URL}/" "${PUBLIC_BASE_URL}/" 6
    ;;

  logs)
    target="${1:-all}"
    case "$target" in
      api) journalctl --user -u "$API_SVC" -n 100 -f ;;
      web) journalctl --user -u "$WEB_SVC" -n 100 -f ;;
      tunnel) journalctl --user -u "$TUNNEL_SVC" -n 100 -f ;;
      *) journalctl --user -u "$API_SVC" -u "$WEB_SVC" -u "$TUNNEL_SVC" -n 100 -f ;;
    esac
    ;;

  *)
    echo "Usage: $(basename "$0") {on [--build]|off|restart|status|logs [api|web|tunnel]}" >&2
    exit 1
    ;;
esac
