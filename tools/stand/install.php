<?php
// Установка WordPress на стенде, включение плагина и темы, красивые ссылки.
[ , $office_wp_dir, $office_home, $office_phase ] = $argv + array( 3 => 'config' );
if ( 'install' === $office_phase ) {
	define( 'WP_INSTALLING', true );
}
$_SERVER["HTTP_HOST"] = parse_url( $office_home, PHP_URL_HOST ) . ":" . parse_url( $office_home, PHP_URL_PORT );
$_SERVER['REQUEST_URI'] = '/';
require $office_wp_dir . '/wp-load.php';
require_once ABSPATH . 'wp-admin/includes/upgrade.php';

if ( 'install' === $office_phase ) {
	if ( ! is_blog_installed() ) {
		wp_install( 'Онлайн-офис', 'admin', 'admin@example.com', true, '', 'admin-pass-1', 'ru_RU' );
	}
	echo "installed\n";
	exit;
}
update_option( 'permalink_structure', '/%postname%/' );
update_option( 'timezone_string', 'Europe/Moscow' );
update_option( 'blogname', 'Онлайн-офис' );

$active = (array) get_option( 'active_plugins', array() );
if ( ! in_array( 'office-core/office-core.php', $active, true ) ) {
	$active[] = 'office-core/office-core.php';
	update_option( 'active_plugins', $active );
}
if ( 'office-app' !== get_option( 'stylesheet' ) ) {
	switch_theme( 'office-app' );
}
delete_option( 'office_app_routes' );
echo "ok\n";
