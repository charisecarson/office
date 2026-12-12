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
		add_filter( 'rest_pre_dispatch', array( self::class, 'rest_method_gate' ), 9, 3 );
		add_filter( 'rest_pre_dispatch', array( self::class, 'rest_users_gate' ), 10, 3 );
		add_filter( 'rest_pre_dispatch', array( self::class, 'rest_client_gate' ), 11, 3 );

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

		add_action( 'admin_init', array( self::class, 'keep_clients_out' ) );
		add_filter( 'login_redirect', array( self::class, 'client_landing' ), 20, 3 );
		add_filter( 'show_admin_bar', array( self::class, 'admin_bar' ), 20 );

		add_action( 'login_form_lostpassword', array( self::class, 'reset_request' ) );
		add_action( 'login_form_retrievepassword', array( self::class, 'reset_request' ) );
		add_filter( 'lost_password_html_link', '__return_empty_string' );

		add_action( 'send_headers', array( self::class, 'headers' ) );
		add_action( 'send_headers', array( self::class, 'app_headers' ) );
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
	 * Клиент не попадает в консоль WordPress: у него только приложение.
	 */
	public static function keep_clients_out(): void {
		if ( office_can_manage() || ! current_user_can( 'office_read' ) ) {
			return;
		}
		if ( wp_doing_ajax() ) {
			wp_die( 'Доступ запрещён.', 403 );
		}
		wp_safe_redirect( home_url( '/' ) );
		exit;
	}

	/**
	 * После входа клиент попадает на главную приложения, а не в консоль.
	 *
	 * @param string $to   Адрес, куда ведёт вход.
	 * @param string $from Запрошенный адрес.
	 * @param mixed  $user Вошедший пользователь или ошибка.
	 */
	public static function client_landing( $to, $from, $user ): string {
		if ( $user instanceof \WP_User && $user->has_cap( 'office_read' ) && ! $user->has_cap( 'office_manage' ) && str_contains( (string) $to, '/wp-admin' ) ) {
			return home_url( '/' );
		}
		return (string) $to;
	}

	/**
	 * Панель администратора только у тех, кто управляет офисом.
	 *
	 * @param bool $show Показывать ли.
	 */
	public static function admin_bar( $show ): bool {
		return (bool) $show && office_can_manage();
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
	 * Запрос GET и HEAD не может притвориться записью: WordPress принимает «?_method=POST» и заголовок X-HTTP-Method-Override
	 * и в GET, а значит ссылка сделала бы запись (№ 306). Приложение этого не использует.
	 *
	 * @param mixed            $result  Ответ, если уже сформирован.
	 * @param \WP_REST_Server  $server  Сервер.
	 * @param \WP_REST_Request $request Запрос.
	 * @return mixed
	 */
	public static function rest_method_gate( $result, $server, $request ) {
		$real = isset( $_SERVER['REQUEST_METHOD'] ) ? strtoupper( sanitize_text_field( wp_unslash( $_SERVER['REQUEST_METHOD'] ) ) ) : '';
		if ( null === $result && in_array( $real, array( 'GET', 'HEAD' ), true ) && $request->get_method() !== $real ) {
			return new \WP_Error( 'rest_method_override', 'Метод запроса подменять нельзя.', array( 'status' => 405 ) );
		}
		return $result;
	}

	/**
	 * Клиент пользуется только маршрутами office/v1: штатный REST WordPress ему закрыт.
	 *
	 * @param mixed            $result  Ответ, если уже сформирован.
	 * @param \WP_REST_Server  $server  Сервер.
	 * @param \WP_REST_Request $request Запрос.
	 * @return mixed
	 */
	public static function rest_client_gate( $result, $server, $request ) {
		if ( null === $result && is_user_logged_in() && ! office_can_manage() && ! str_starts_with( $request->get_route(), '/office/v1/' ) ) {
			return new \WP_Error( 'rest_forbidden', 'Недостаточно прав.', array( 'status' => 403 ) );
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
	 * Запрос на сброс пароля (№ 306). Клиенты пароль сами не сбрасывают: его меняет владелица. Запрос не от владелицы, на
	 * несуществующего пользователя и сверх часового потолка заканчивается тем же «проверь почту», что и настоящий: так не узнать,
	 * какие логины есть, и не засыпать почту владелицы. Ссылки «Забыли пароль?» на странице входа нет; владелица открывает
	 * /wp-login.php?action=lostpassword сама.
	 */
	public static function reset_request(): void {
		// phpcs:ignore WordPress.Security.NonceVerification.Missing -- ничего не меняет: решает, пускать ли запрос к штатной обработке.
		if ( ! isset( $_SERVER['REQUEST_METHOD'] ) || 'POST' !== $_SERVER['REQUEST_METHOD'] ) {
			return;
		}
		$login = isset( $_POST['user_login'] ) ? trim( sanitize_text_field( wp_unslash( $_POST['user_login'] ) ) ) : ''; // phpcs:ignore WordPress.Security.NonceVerification.Missing
		$user  = '' === $login ? false : get_user_by( is_email( $login ) ? 'email' : 'login', $login );
		if ( $user && user_can( $user, 'office_manage' ) && self::reset_budget() ) {
			return;
		}
		wp_safe_redirect( add_query_arg( 'checkemail', 'confirm', wp_login_url() ) );
		exit;
	}

	/**
	 * Часовой потолок настоящих запросов сброса: по адресу и общий.
	 */
	private static function reset_budget(): bool {
		$keys   = array(
			'office_reset_ip_' . md5( Login_Limiter::client_ip() ) => 3,
			'office_reset_all' => 6,
		);
		$now    = time();
		$states = array();
		foreach ( $keys as $key => $max ) {
			$state = get_transient( $key );
			if ( ! is_array( $state ) || $now - (int) ( $state['since'] ?? 0 ) >= HOUR_IN_SECONDS ) {
				$state = array(
					'since' => $now,
					'n'     => 0,
				);
			}
			if ( $state['n'] >= $max ) {
				return false;
			}
			++$state['n'];
			$states[ $key ] = $state;
		}
		foreach ( $states as $key => $state ) {
			set_transient( $key, $state, HOUR_IN_SECONDS );
		}
		return true;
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
	 * Заголовки только страниц приложения (№ 307): политика содержимого не даёт выполнить чужой скрипт, даже если он попал
	 * в страницу, и не пускает запросы на чужие узлы. Выдача файлов получает свои заголовки сама.
	 * Микрофон разрешён только своему сайту: он нужен голосовому вводу в редакторе (№ 787).
	 */
	public static function app_headers(): void {
		if ( headers_sent() ) {
			return;
		}
		$path = isset( $_SERVER['REQUEST_URI'] ) ? (string) wp_parse_url( sanitize_url( wp_unslash( $_SERVER['REQUEST_URI'] ) ), PHP_URL_PATH ) : '';
		if ( str_starts_with( $path, '/file/' ) || str_starts_with( $path, '/office-sandbox/' ) ) {
			return;
		}
		header( "Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-src 'self' https://docs.google.com; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'" );
		header( 'Permissions-Policy: camera=(), microphone=(self), geolocation=(), payment=(), usb=()' );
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
