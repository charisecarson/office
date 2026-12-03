#!/usr/bin/env bash
# Стенд для проверки: MariaDB + WordPress 6.9 + PHP-сервер. Плагин и тема подключены ссылками из репозитория.
# Использование: tools/stand/up.sh [каталог стенда]; WordPress лежит в <каталог>/wp, при отсутствии скачивается wordpress-6.9.zip с wordpress.org.
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
STAND="${1:-${STAND_DIR:-/home/claude/stand}}"
WP="$STAND/wp"
DB="$STAND/db"
PORT="${STAND_PORT:-8080}"
DBPORT=3307

if [ ! -f "$WP/wp-settings.php" ]; then
  mkdir -p "$STAND"
  TMP="$(mktemp -d)"
  curl -fsSL -o "$TMP/wp.zip" https://wordpress.org/wordpress-6.9.zip
  unzip -q "$TMP/wp.zip" -d "$TMP"
  rm -rf "$WP"
  mv "$TMP/wordpress" "$WP"
  rm -rf "$TMP"
fi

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
// Только стенд: тестовая страница-инструмент «Пустышка» (в релизе флага нет).
define( 'OFFICE_DEV_TOOLS', true );
define( 'WP_HOME', 'http://127.0.0.1:$PORT' );
define( 'WP_SITEURL', 'http://127.0.0.1:$PORT' );
if ( ! defined( 'ABSPATH' ) ) { define( 'ABSPATH', __DIR__ . '/' ); }
require_once ABSPATH . 'wp-settings.php';
PHP

mkdir -p "$WP/wp-content/plugins" "$WP/wp-content/themes" "$WP/wp-content/uploads"
ln -sfn "$REPO/plugin/office-core" "$WP/wp-content/plugins/office-core"
ln -sfn "$REPO/theme/office-app" "$WP/wp-content/themes/office-app"

# Только стенд: автообновления выключены; письма не отправляются, а пишутся строками JSON в <каталог>/mail.log; окно писем о комментариях берётся из
# файла <каталог>/mail-window (секунды), если он есть.
mkdir -p "$WP/wp-content/mu-plugins"
cat >"$WP/wp-content/mu-plugins/office-stand.php" <<PHP
<?php
// Ядро стенда не обновляется само: иначе посреди прогона cron ставит новую версию и сайт отвечает 503 (режим обслуживания).
add_filter( 'automatic_updater_disabled', '__return_true' );
add_filter( 'pre_wp_mail', static function ( \$null, \$atts ) {
	file_put_contents( '$STAND/mail.log', wp_json_encode( array( 'to' => \$atts['to'], 'subject' => \$atts['subject'], 'message' => \$atts['message'], 'at' => time() ), JSON_UNESCAPED_UNICODE ) . "\n", FILE_APPEND );
	return true;
}, 10, 2 );
add_filter( 'office_purge_seconds', static function ( \$seconds ) {
	\$file = '$STAND/purge-seconds';
	clearstatcache( true, \$file );
	return is_file( \$file ) ? (int) trim( (string) file_get_contents( \$file ) ) : \$seconds;
} );
add_filter( 'office_comment_mail_window', static function ( \$window ) {
	\$file = '$STAND/mail-window';
	clearstatcache( true, \$file ); // воркеры php -S живут долго: без этого появление файла может остаться незамеченным
	return is_file( \$file ) ? (int) trim( (string) file_get_contents( \$file ) ) : \$window;
} );
PHP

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
