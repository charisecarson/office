<?php
/**
 * Гигиена: закрытие от гостей, XML-RPC, индексация, регистрация, cookie, заголовки.
 *
 * @package Office\Core
 */

namespace Office\Core;

defined( 'ABSPATH' ) || exit;

/**
 * Защита живёт в плагине и не зависит от активной темы.
 */
final class Hardening {

	/**
	 * Подключает хуки.
	 */
	public static function register(): void {
		add_action( 'template_redirect', array( self::class, 'gate' ), 0 );
		add_filter( 'rest_authentication_errors', array( self::class, 'rest_gate' ), 110 );
		add_filter( 'rest_pre_dispatch', array( self::class, 'rest_users_gate' ), 10, 3 );

		if ( defined( 'XMLRPC_REQUEST' ) && XMLRPC_REQUEST ) {
			add_action( 'init', array( self::class, 'deny' ), 0 );
		}
		add_filter( 'xmlrpc_enabled', '__return_false' );
		add_filter( 'xmlrpc_methods', '__return_empty_array' );
		add_filter( 'pings_open', '__return_false' );
		add_filter( 'wp_headers', array( self::class, 'strip_pingback' ) );

		add_filter( 'pre_option_blog_public', array( self::class, 'zero' ) );
		add_filter( 'pre_option_users_can_register', array( self::class, 'zero' ) );
		add_filter( 'robots_txt', array( self::class, 'robots' ) );
		add_filter( 'wp_sitemaps_enabled', '__return_false' );
		add_filter( 'wp_is_application_passwords_available', '__return_false' );

		add_filter( 'secure_auth_cookie', array( self::class, 'secure_cookie' ) );
		add_filter( 'secure_logged_in_cookie', array( self::class, 'secure_cookie' ) );

		add_action( 'send_headers', array( self::class, 'headers' ) );
		add_action( 'login_init', array( self::class, 'headers' ) );
	}

	/**
	 * Гость с любой страницы уходит на стандартный вход.
	 */
	public static function gate(): void {
		if ( is_user_logged_in() || is_robots() || is_favicon() ) {
			return;
		}

		$uri    = isset( $_SERVER['REQUEST_URI'] ) ? sanitize_url( wp_unslash( $_SERVER['REQUEST_URI'] ) ) : '/';
		$origin = (string) preg_replace( '#^(https?://[^/]+).*$#', '$1', home_url() );
		$target = $origin . '/' . ltrim( $uri, '/' );

		nocache_headers();
		wp_safe_redirect( wp_login_url( $target ) );
		exit;
	}

	/**
	 * REST закрыт для гостей целиком, включая штатные маршруты WordPress.
	 *
	 * @param \WP_Error|null|true $result Результат предыдущих проверок.
	 * @return \WP_Error|null|true
	 */
	public static function rest_gate( $result ) {
		if ( is_wp_error( $result ) ) {
			return $result;
		}
		if ( ! is_user_logged_in() ) {
			return new \WP_Error( 'rest_not_logged_in', 'Нужно войти.', array( 'status' => 401 ) );
		}
		return $result;
	}

	/**
	 * Список пользователей WordPress через REST — только тем, кто может их перечислять.
	 *
	 * @param mixed            $result  Ответ, если уже сформирован.
	 * @param \WP_REST_Server  $server  Сервер.
	 * @param \WP_REST_Request $request Запрос.
	 * @return mixed
	 */
	public static function rest_users_gate( $result, $server, $request ) {
		if ( null === $result && str_starts_with( $request->get_route(), '/wp/v2/users' ) && ! current_user_can( 'list_users' ) ) {
			return new \WP_Error( 'rest_forbidden', 'Недостаточно прав.', array( 'status' => 403 ) );
		}
		return $result;
	}

	/**
	 * Отказ для XML-RPC.
	 */
	public static function deny(): void {
		status_header( 403 );
		exit;
	}

	/**
	 * Убирает заголовок X-Pingback.
	 *
	 * @param array<string,string> $headers Заголовки.
	 * @return array<string,string>
	 */
	public static function strip_pingback( array $headers ): array {
		unset( $headers['X-Pingback'] );
		return $headers;
	}

	/**
	 * Значение «0» для опций blog_public и users_can_register.
	 */
	public static function zero(): string {
		return '0';
	}

	/**
	 * Файл robots.txt запрещает обход всего сайта.
	 */
	public static function robots(): string {
		return "User-agent: *\nDisallow: /\n";
	}

	/**
	 * Cookie входа с флагом Secure, если сайт работает по HTTPS.
	 *
	 * @param bool $secure Значение WordPress.
	 */
	public static function secure_cookie( $secure ): bool {
		return (bool) $secure || 'https' === wp_parse_url( home_url(), PHP_URL_SCHEME );
	}

	/**
	 * Заголовки страниц приложения и входа.
	 */
	public static function headers(): void {
		if ( headers_sent() ) {
			return;
		}
		header( 'X-Frame-Options: SAMEORIGIN' );
		header( 'Referrer-Policy: same-origin' );
		header( 'X-Content-Type-Options: nosniff' );
		header( 'X-Robots-Tag: noindex, nofollow' );
	}
}
