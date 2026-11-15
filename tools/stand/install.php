<?php
// Установка WordPress на стенде, включение плагина и темы, красивые ссылки.
[ , $office_wp_dir, $office_home, $office_phase, $office_arg ] = $argv + array( 3 => 'config', 4 => '' );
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
if ( 'member' === $office_phase ) {
	// Проверка клиентского доступа: пользователь client с ролью office_client и участие в проекте.
	$office_user = get_user_by( 'login', 'client' );
	if ( ! $office_user ) {
		$office_uid = wp_insert_user(
			array(
				'user_login' => 'client',
				'user_pass'  => 'client-pass-1',
				'user_email' => 'client@example.com',
				'role'       => 'office_client',
			)
		);
	} else {
		$office_uid = $office_user->ID;
	}
	if ( (int) $office_arg > 0 ) {
		global $wpdb;
		$wpdb->replace(
			$wpdb->prefix . 'office_project_members',
			array(
				'project_id' => (int) $office_arg,
				'user_id'    => $office_uid,
				'role'       => 'client',
				'created_at' => gmdate( 'Y-m-d H:i:s' ),
			)
		);
	}
	echo "member\n";
	exit;
}
if ( 'manager' === $office_phase ) {
	// Второй владелец (роль администратор): проверка того, что личный план не виден другому владельцу.
	if ( ! get_user_by( 'login', 'owner2' ) ) {
		wp_insert_user(
			array(
				'user_login' => 'owner2',
				'user_pass'  => 'owner2-pass-1',
				'user_email' => 'owner2@example.com',
				'role'       => 'administrator',
			)
		);
	}
	echo "manager\n";
	exit;
}
if ( 'manager-drop' === $office_phase ) {
	// Убирает второго владельца: он получал бы письма о комментариях и мешал бы сценариям шага 6.2.
	require_once ABSPATH . 'wp-admin/includes/user.php';
	$office_owner2 = get_user_by( 'login', 'owner2' );
	if ( $office_owner2 ) {
		wp_delete_user( $office_owner2->ID );
	}
	echo "manager-drop\n";
	exit;
}
if ( 'fulltext' === $office_phase || 'fulltext-drop' === $office_phase ) {
	// Проверка поиска без индекса: убрать полнотекстовые индексы или создать их заново.
	global $wpdb;
	if ( 'fulltext-drop' === $office_phase ) {
		foreach ( array( 'notes' => 'ft_text', 'nodes' => 'ft_title' ) as $office_table => $office_index ) {
			$wpdb->query( 'ALTER TABLE ' . Office\Core\Schema::table( $office_table ) . ' DROP INDEX ' . $office_index );
		}
	} else {
		Office\Core\Schema::ensure_fulltext();
	}
	echo json_encode( Office\Core\Schema::fulltext_status() ) . "\n";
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
