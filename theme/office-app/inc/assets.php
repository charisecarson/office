<?php
/**
 * Стили, скрипты и очистка шапки страницы.
 *
 * @package Office\App
 */

defined( 'ABSPATH' ) || exit;

/**
 * Адрес и версия собранного файла. Версия — время изменения, чтобы браузер не держал старое.
 *
 * @param string $file Имя в assets/dist/.
 * @return array{0:string,1:string}
 */
function office_asset( string $file ): array {
	$path = OFFICE_APP_DIR . '/assets/dist/' . $file;
	$ver  = is_readable( $path ) ? (string) filemtime( $path ) : OFFICE_APP_VERSION;
	return array( get_template_directory_uri() . '/assets/dist/' . $file, $ver );
}

add_action(
	'wp_enqueue_scripts',
	static function (): void {
		foreach ( array( 'wp-block-library', 'wp-block-library-theme', 'classic-theme-styles', 'global-styles' ) as $handle ) {
			wp_dequeue_style( $handle );
		}

		[ $app, $ver ] = office_asset( 'app.css' );
		wp_enqueue_style( 'office-app', $app, array(), $ver );

		[ $phone, $ver ] = office_asset( 'phone.css' );
		wp_enqueue_style( 'office-phone', $phone, array( 'office-app' ), $ver, '(max-width: 760px)' );

		[ $js, $ver ] = office_asset( 'app.js' );
		wp_enqueue_script_module( 'office-app', $js, array(), $ver );
	},
	20
);

add_action(
	'wp_head',
	static function (): void {
		$font = get_template_directory_uri() . '/assets/fonts/jost-cyrillic-wght-normal.woff2';
		printf( '<link rel="preload" href="%s" as="font" type="font/woff2" crossorigin>' . "\n", esc_url( $font ) );
	},
	1
);

remove_action( 'wp_head', 'print_emoji_detection_script', 7 );
remove_action( 'wp_print_styles', 'print_emoji_styles' );
remove_action( 'wp_head', 'rsd_link' );
remove_action( 'wp_head', 'wp_generator' );
remove_action( 'wp_head', 'wp_shortlink_wp_head' );
remove_action( 'wp_head', 'rest_output_link_wp_head' );
remove_action( 'wp_head', 'wp_oembed_add_discovery_links' );
remove_action( 'wp_head', 'feed_links', 2 );
remove_action( 'wp_head', 'feed_links_extra', 3 );
remove_action( 'wp_head', 'adjacent_posts_rel_link_wp_head' );
remove_action( 'template_redirect', 'rest_output_link_header', 11 );
remove_action( 'template_redirect', 'wp_shortlink_header', 11 );

/**
 * Данные для скриптов: адрес REST и nonce.
 */
function office_app_config(): string {
	$config = array(
		'rest'      => untrailingslashit( rest_url( 'office/v1' ) ),
		'nonce'     => wp_create_nonce( 'wp_rest' ),
		'home'      => home_url( '/' ),
		'user'      => get_current_user_id(),
		'today'     => wp_date( 'Y-m-d' ),
		'tags'      => office_can_manage() ? Office\Core\Card_Tags::all() : array(),
		'toolIcons' => office_can_manage() ? Office\Core\Tools::ICONS : array(),
	);
	return (string) wp_json_encode( $config, JSON_HEX_TAG | JSON_HEX_AMP | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES );
}

/**
 * Значок вкладки: SVG из темы, на экранах приложения и на странице входа.
 */
function office_app_favicon(): void {
	printf(
		'<link rel="icon" type="image/svg+xml" href="%s">' . "\n",
		esc_url( get_template_directory_uri() . '/assets/favicon.svg' )
	);
}
add_action( 'wp_head', 'office_app_favicon', 1 );
add_action( 'login_head', 'office_app_favicon', 1 );
remove_action( 'wp_head', 'wp_site_icon', 99 );
