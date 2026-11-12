#!/usr/bin/env bash
# Стенд для проверки: MariaDB + WordPress 6.9 + PHP-сервер. Плагин и тема подключены ссылками из репозитория.
# Использование: tools/stand/up.sh [каталог стенда]; WordPress должен лежать в <каталог>/wp (git clone --branch 6.9).
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
STAND="${1:-${STAND_DIR:-/home/claude/stand}}"
WP="$STAND/wp"
DB="$STAND/db"
PORT="${STAND_PORT:-8080}"
DBPORT=3307

[ -f "$WP/wp-settings.php" ] || { echo "Нет WordPress в $WP"; exit 1; }

if ! mariadb -h127.0.0.1 -P$DBPORT -uroot -e 'select 1' >/dev/null 2>&1; then
  [ -d "$DB/mysql" ] || mariadb-install-db --user=root --datadir="$DB" --auth-root-authentication-method=normal >/dev/null
  nohup mariadbd --user=root --datadir="$DB" --port=$DBPORT --bind-address=127.0.0.1 --socket="$STAND/db.sock" \
    --pid-file="$STAND/db.pid" >"$STAND/db.log" 2>&1 &
  for _ in $(seq 1 40); do mariadb -h127.0.0.1 -P$DBPORT -uroot -e 'select 1' >/dev/null 2>&1 && break; sleep 0.5; done
fi
mariadb -h127.0.0.1 -P$DBPORT -uroot -e "CREATE DATABASE IF NOT EXISTS office CHARACTER SET utf8mb4"

cat >"$WP/wp-config.php" <<PHP
<?php
define( 'DB_NAME', 'office' );
define( 'DB_USER', 'root' );
define( 'DB_PASSWORD', '' );
define( 'DB_HOST', '127.0.0.1:$DBPORT' );
define( 'DB_CHARSET', 'utf8mb4' );
define( 'DB_COLLATE', '' );
define( 'AUTH_KEY', 'stand' ); define( 'SECURE_AUTH_KEY', 'stand' ); define( 'LOGGED_IN_KEY', 'stand' ); define( 'NONCE_KEY', 'stand' );
define( 'AUTH_SALT', 'stand' ); define( 'SECURE_AUTH_SALT', 'stand' ); define( 'LOGGED_IN_SALT', 'stand' ); define( 'NONCE_SALT', 'stand' );
\$table_prefix = 'wp_';
define( 'WP_DEBUG', true );
define( 'WP_DEBUG_LOG', '$STAND/debug.log' );
define( 'WP_DEBUG_DISPLAY', false );
define( 'DISALLOW_FILE_EDIT', true );
define( 'WP_HOME', 'http://127.0.0.1:$PORT' );
define( 'WP_SITEURL', 'http://127.0.0.1:$PORT' );
if ( ! defined( 'ABSPATH' ) ) { define( 'ABSPATH', __DIR__ . '/' ); }
require_once ABSPATH . 'wp-settings.php';
PHP

mkdir -p "$WP/wp-content/plugins" "$WP/wp-content/themes" "$WP/wp-content/uploads"
ln -sfn "$REPO/plugin/office-core" "$WP/wp-content/plugins/office-core"
ln -sfn "$REPO/theme/office-app" "$WP/wp-content/themes/office-app"

cat >"$STAND/router.php" <<'PHP'
<?php
$path = parse_url( $_SERVER['REQUEST_URI'], PHP_URL_PATH );
$file = $_SERVER['DOCUMENT_ROOT'] . $path;
if ( '/' !== $path && is_file( $file ) && ! str_ends_with( $file, '.php' ) ) {
	return false;
}
if ( is_file( $file ) && str_ends_with( $file, '.php' ) ) {
	chdir( dirname( $file ) );
	require $file;
	return true;
}
chdir( $_SERVER['DOCUMENT_ROOT'] );
$_SERVER['SCRIPT_NAME'] = '/index.php';
require $_SERVER['DOCUMENT_ROOT'] . '/index.php';
PHP

# Установка и настройка (повторный запуск безопасен)
php -d display_errors=1 "$REPO/tools/stand/install.php" "$WP" "http://127.0.0.1:$PORT" install
php -d display_errors=1 "$REPO/tools/stand/install.php" "$WP" "http://127.0.0.1:$PORT" config

if ! curl -fs "http://127.0.0.1:$PORT/wp-login.php" -o /dev/null 2>&1; then
  PHP_CLI_SERVER_WORKERS=6 nohup php -S 127.0.0.1:$PORT -t "$WP" -d upload_max_filesize=64M -d post_max_size=64M -d memory_limit=512M \
    "$STAND/router.php" >"$STAND/php.log" 2>&1 &
  for _ in $(seq 1 40); do curl -fs "http://127.0.0.1:$PORT/wp-login.php" -o /dev/null && break; sleep 0.5; done
fi
echo "Стенд: http://127.0.0.1:$PORT  вход admin / admin-pass-1"
