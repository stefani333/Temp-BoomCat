#!/bin/sh
set -eu

ROOT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")/../.." && pwd)
APP_DIR="$ROOT_DIR/apps/game-server"
LOG_DIR="$APP_DIR/logs"
PID_FILE="$LOG_DIR/game-server.pid"
LOG_FILE="$LOG_DIR/game-server-daemon.log"
PORT=${BOMBCAT_SERVER_PORT:-7001}

listener_pid() {
  lsof -nP -t -iTCP:"$PORT" -sTCP:LISTEN 2>/dev/null | head -n 1 || true
}

case "${1:-start}" in
  start)
    mkdir -p "$LOG_DIR"
    current_pid=$(listener_pid)
    if [ -n "$current_pid" ]; then
      printf 'API already listens on port %s (PID %s)\n' "$PORT" "$current_pid"
      exit 0
    fi
    if [ -f "$PID_FILE" ]; then
      old_pid=$(cat "$PID_FILE")
      if kill -0 "$old_pid" 2>/dev/null; then
        printf 'PID file points to running process %s, but port %s is not listening\n' "$old_pid" "$PORT" >&2
        exit 1
      fi
      rm -f "$PID_FILE"
    fi
    (
      cd "$APP_DIR"
      NODE_ENV=development nohup node bootstrap.js >> "$LOG_FILE" 2>&1 < /dev/null &
      echo $! > "$PID_FILE"
    )
    attempt=0
    while [ "$attempt" -lt 30 ]; do
      current_pid=$(listener_pid)
      if [ -n "$current_pid" ]; then
        printf 'API is listening on port %s (PID %s). Log: %s\n' "$PORT" "$current_pid" "$LOG_FILE"
        exit 0
      fi
      if [ -f "$PID_FILE" ] && ! kill -0 "$(cat "$PID_FILE")" 2>/dev/null; then
        printf 'API exited during startup. Check %s\n' "$LOG_FILE" >&2
        exit 1
      fi
      sleep 1
      attempt=$((attempt + 1))
    done
    printf 'API did not listen on port %s within 30 seconds. Check %s\n' "$PORT" "$LOG_FILE" >&2
    exit 1
    ;;
  stop)
    current_pid=$(listener_pid)
    if [ -z "$current_pid" ]; then
      rm -f "$PID_FILE"
      printf 'API is not listening on port %s\n' "$PORT"
      exit 0
    fi
    kill -TERM "$current_pid"
    attempt=0
    while [ "$attempt" -lt 15 ] && [ -n "$(listener_pid)" ]; do
      sleep 1
      attempt=$((attempt + 1))
    done
    if [ -n "$(listener_pid)" ]; then
      printf 'API process %s did not stop within 15 seconds\n' "$current_pid" >&2
      exit 1
    fi
    rm -f "$PID_FILE"
    printf 'API stopped\n'
    ;;
  status)
    current_pid=$(listener_pid)
    if [ -n "$current_pid" ]; then
      printf 'API is listening on port %s (PID %s)\n' "$PORT" "$current_pid"
      exit 0
    fi
    printf 'API is not listening on port %s\n' "$PORT"
    exit 1
    ;;
  logs)
    touch "$LOG_FILE"
    tail -f "$LOG_FILE"
    ;;
  *)
    printf 'Usage: %s {start|stop|status|logs}\n' "$0" >&2
    exit 2
    ;;
esac
