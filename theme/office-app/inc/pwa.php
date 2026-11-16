<?php
/**
 * Установка на телефон: манифест приложения и мета-теги.
 *
 * @package Office\App
 */

defined( 'ABSPATH' ) || exit;

const OFFICE_APP_THEME_COLOR = '#F4EFE6';

/**
 * Манифест. В нём нет данных офиса, поэтому он открыт и гостю: браузер читает его без входа.
 *
 * @return array<string,mixed>
 */
function office_app_manifest(): array {
	$assets = get_template_directory_uri() . '/assets/';
	$name   = wp_specialchars_decode( get_bloginfo( 'name' ), ENT_QUOTES );

	return array(
		'name'             => $name,
		'short_name'       => mb_substr( $name, 0, 12 ),
		'lang'             => 'ru',
		'id'               => '/',
		'start_url'        => '/',
		'scope'            => '/',
		'display'          => 'standalone',
		'orientation'      => 'any',
		'background_color' => OFFICE_APP_THEME_COLOR,
		'theme_color'      => OFFICE_APP_THEME_COLOR,
		'icons'            => array(
			array(
				'src'     => $assets . 'icon-192.png',
				'sizes'   => '192x192',
				'type'    => 'image/png',
				'purpose' => 'any',
			),
			array(
				'src'     => $assets . 'icon-512.png',
				'sizes'   => '512x512',
				'type'    => 'image/png',
				'purpose' => 'any',
			),
			array(
				'src'     => $assets . 'icon-maskable-512.png',
				'sizes'   => '512x512',
				'type'    => 'image/png',
				'purpose' => 'maskable',
			),
		),
	);
}

/**
 * Service worker. Ничего не кеширует и не подменяет ответы: нужен только браузеру,
 * чтобы признать сайт устанавливаемым. Данные офиса не оседают на устройстве.
 */
function office_app_sw(): string {
	return "self.addEventListener('install', () => self.skipWaiting());\n"
		. "self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));\n"
		. "self.addEventListener('fetch', () => {});\n";
}

// Отдаются на init, раньше проверки входа (template_redirect), и без правил адресов.
add_action(
	'init',
	static function (): void {
		$path = isset( $_SERVER['REQUEST_URI'] ) ? (string) wp_parse_url( sanitize_url( wp_unslash( $_SERVER['REQUEST_URI'] ) ), PHP_URL_PATH ) : '';
		if ( '/manifest.webmanifest' === $path ) {
			status_header( 200 );
			header( 'Content-Type: application/manifest+json; charset=utf-8' );
			header( 'Cache-Control: public, max-age=3600' );
			header( 'X-Content-Type-Options: nosniff' );
			echo wp_json_encode( office_app_manifest(), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- JSON.
			exit;
		}
		if ( '/sw.js' === $path ) {
			status_header( 200 );
			header( 'Content-Type: text/javascript; charset=utf-8' );
			header( 'Cache-Control: no-cache' );
			header( 'Service-Worker-Allowed: /' );
			header( 'X-Content-Type-Options: nosniff' );
			echo office_app_sw(); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- Статический скрипт.
			exit;
		}
	},
	0
);

/**
 * Мета-теги: манифест, цвет строки состояния, значок для iPhone.
 */
function office_app_pwa_head(): void {
	printf( '<link rel="manifest" href="%s">' . "\n", esc_url( home_url( '/manifest.webmanifest' ) ) );
	$theme = office_app_theme();
	if ( '' === $theme ) {
		printf( '<meta name="theme-color" content="%s" media="(prefers-color-scheme: light)">' . "\n", esc_attr( OFFICE_APP_THEME_COLOR ) );
		printf( '<meta name="theme-color" content="%s" media="(prefers-color-scheme: dark)">' . "\n", esc_attr( OFFICE_APP_THEME_DARK ) );
	} else {
		printf( '<meta name="theme-color" content="%s">' . "\n", esc_attr( 'dark' === $theme ? OFFICE_APP_THEME_DARK : OFFICE_APP_THEME_COLOR ) );
	}
	echo '<meta name="mobile-web-app-capable" content="yes">' . "\n";
	echo '<meta name="apple-mobile-web-app-capable" content="yes">' . "\n";
	printf( '<meta name="apple-mobile-web-app-title" content="%s">' . "\n", esc_attr( get_bloginfo( 'name' ) ) );
	printf( '<link rel="apple-touch-icon" href="%s">' . "\n", esc_url( get_template_directory_uri() . '/assets/apple-touch-icon.png' ) );
}
add_action( 'wp_head', 'office_app_pwa_head', 1 );
add_action( 'login_head', 'office_app_pwa_head', 1 );
