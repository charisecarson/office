<?php
/**
 * Нормализация простого текста.
 *
 * @package Office\Core
 */

namespace Office\Core;

defined( 'ABSPATH' ) || exit;

/**
 * Названия хранятся как набраны (с «<» и «&»), экранируются при выводе.
 */
final class Text {

	/**
	 * Одна строка: без управляющих символов, пробелы схлопнуты, края обрезаны.
	 *
	 * @param mixed $value Входное значение.
	 */
	public static function line( mixed $value ): string {
		if ( ! is_string( $value ) ) {
			return '';
		}
		$value = wp_check_invalid_utf8( $value );
		$value = (string) preg_replace( '/[\p{Cc}\x{2028}\x{2029}\x{202A}-\x{202E}\x{2066}-\x{2069}\x{FEFF}]+/u', ' ', $value );
		$value = (string) preg_replace( '/\s+/u', ' ', $value );
		return trim( $value );
	}

	/**
	 * Длина в символах.
	 *
	 * @param string $value Строка.
	 */
	public static function length( string $value ): int {
		return mb_strlen( $value, 'UTF-8' );
	}

	/**
	 * Имя человека в подписях (посты, комментарии, письма): имя пользователя, а при пустом — отображаемое имя. Псевдоним
	 * (никнейм) здесь не используется: он нужен только приветствию на главной.
	 *
	 * @param \WP_User|false|null $user Пользователь.
	 */
	public static function person( $user ): string {
		if ( ! $user instanceof \WP_User ) {
			return '';
		}
		$name = self::line( (string) $user->first_name );
		return '' !== $name ? $name : self::line( (string) $user->display_name );
	}
}
