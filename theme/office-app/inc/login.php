<?php
/**
 * Оформление стандартной формы входа WordPress. Своей формы нет.
 *
 * @package Office\App
 */

defined( 'ABSPATH' ) || exit;

add_action(
	'login_enqueue_scripts',
	static function (): void {
		[ $css, $ver ] = office_asset( 'login.css' );
		wp_enqueue_style( 'office-login', $css, array(), $ver );
	}
);

add_filter( 'login_headerurl', static fn() => home_url( '/' ) );
add_filter( 'login_headertext', static fn() => get_bloginfo( 'name' ) );
add_filter( 'login_display_language_dropdown', '__return_false' );
add_filter( 'login_site_html_link', '__return_empty_string' );

// После входа без адреса возврата — на главную офиса, а не в консоль WordPress.
add_filter(
	'login_redirect',
	static function ( string $redirect_to, string $requested ): string {
		return '' === $requested ? home_url( '/' ) : $redirect_to;
	},
	10,
	2
);
