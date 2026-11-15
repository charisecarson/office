<?php
/**
 * Ограничение перебора пароля: 5 неудачных попыток с одного IP — пауза 15 минут.
 *
 * @package Office\Core
 */

namespace Office\Core;

defined( 'ABSPATH' ) || exit;

/**
 * Счётчик на transients. Успешный вход счётчик не обнуляет (№ 306): иначе тот, у кого есть свой пароль (клиент), входил бы
 * между четвёртой и пятой попытками и без предела подбирал чужой. Счётчик гаснет сам через 15 минут после последней ошибки.
 * IP берётся из REMOTE_ADDR; за прокси — из заголовка,
 * указанного константой OFFICE_TRUSTED_PROXY_HEADER в wp-config.php.
 */
final class Login_Limiter {

	public const MAX_ATTEMPTS = 5;
	public const LOCK_SECONDS = 900;

	private const PREFIX = 'office_login_';

	/**
	 * Подключает хуки.
	 */
	public static function register(): void {
		add_filter( 'authenticate', array( self::class, 'check' ), 99 );
		add_filter( 'authenticate', array( self::class, 'generic_error' ), 100 );
		add_action( 'wp_login_failed', array( self::class, 'failed' ) );
	}

	/**
	 * IP клиента глазами сервера.
	 */
	public static function client_ip(): string {
		if ( defined( 'OFFICE_TRUSTED_PROXY_HEADER' ) && is_string( OFFICE_TRUSTED_PROXY_HEADER ) ) {
			$header = OFFICE_TRUSTED_PROXY_HEADER;
			if ( ! empty( $_SERVER[ $header ] ) ) {
				$parts = explode( ',', sanitize_text_field( wp_unslash( $_SERVER[ $header ] ) ) );
				$ip    = trim( (string) end( $parts ) );
				if ( filter_var( $ip, FILTER_VALIDATE_IP ) ) {
					return $ip;
				}
			}
		}

		$ip = isset( $_SERVER['REMOTE_ADDR'] ) ? sanitize_text_field( wp_unslash( $_SERVER['REMOTE_ADDR'] ) ) : '';
		return filter_var( $ip, FILTER_VALIDATE_IP ) ? $ip : '0.0.0.0';
	}

	/**
	 * Секунд до снятия блокировки; 0 — вход открыт.
	 */
	public static function seconds_left(): int {
		$state = self::state();
		return max( 0, $state['until'] - time() );
	}

	/**
	 * Не пускает дальше, пока IP заблокирован.
	 *
	 * @param \WP_User|\WP_Error|null $user Результат проверки пароля.
	 * @return \WP_User|\WP_Error|null
	 */
	public static function check( $user ) {
		$left = self::seconds_left();
		if ( $left <= 0 ) {
			return $user;
		}
		$minutes = (int) ceil( $left / 60 );
		return new \WP_Error(
			'office_locked',
			sprintf( 'Слишком много неудачных попыток. Вход откроется через %d мин.', $minutes )
		);
	}

	/**
	 * Одинаковое сообщение для неверного имени и неверного пароля: не выдаёт, какие имена есть.
	 *
	 * @param \WP_User|\WP_Error|null $user Результат проверки.
	 * @return \WP_User|\WP_Error|null
	 */
	public static function generic_error( $user ) {
		if ( ! is_wp_error( $user ) ) {
			return $user;
		}
		$codes = array( 'invalid_username', 'invalid_email', 'incorrect_password' );
		if ( array_intersect( $codes, $user->get_error_codes() ) ) {
			return new \WP_Error( 'office_bad_login', 'Неверное имя пользователя или пароль.' );
		}
		return $user;
	}

	/**
	 * Неудачная попытка.
	 */
	public static function failed(): void {
		$state = self::state();
		if ( $state['until'] > time() ) {
			return;
		}

		++$state['count'];
		if ( $state['count'] >= self::MAX_ATTEMPTS ) {
			$state = array(
				'count' => 0,
				'until' => time() + self::LOCK_SECONDS,
			);
		}
		set_transient( self::key(), $state, self::LOCK_SECONDS );
	}

	/**
	 * Ключ счётчика для текущего IP.
	 */
	private static function key(): string {
		return self::PREFIX . md5( self::client_ip() );
	}

	/**
	 * Состояние счётчика.
	 *
	 * @return array{count:int,until:int}
	 */
	private static function state(): array {
		$state = get_transient( self::key() );
		return array(
			'count' => is_array( $state ) ? (int) ( $state['count'] ?? 0 ) : 0,
			'until' => is_array( $state ) ? (int) ( $state['until'] ?? 0 ) : 0,
		);
	}
}
