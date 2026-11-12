<?php
/**
 * Настройки плагина.
 *
 * @package Office\Core
 */

namespace Office\Core;

defined( 'ABSPATH' ) || exit;

/**
 * Пока одна настройка: лимит размера файла в МБ.
 */
final class Settings {

	private const OPTION      = 'office_settings';
	public const DEFAULT_MB   = 20;
	private const BYTES_IN_MB = 1048576;

	/**
	 * Лимит хостинга в МБ (upload_max_filesize и post_max_size).
	 */
	public static function host_limit_mb(): int {
		return max( 1, (int) floor( wp_max_upload_size() / self::BYTES_IN_MB ) );
	}

	/**
	 * Действующий лимит: сохранённый, но не больше лимита хостинга.
	 */
	public static function max_file_mb(): int {
		$stored = get_option( self::OPTION, array() );
		$mb     = is_array( $stored ) && isset( $stored['max_file_mb'] ) ? (int) $stored['max_file_mb'] : self::DEFAULT_MB;
		return max( 1, min( $mb, self::host_limit_mb() ) );
	}

	/**
	 * Сохраняет лимит.
	 *
	 * @param int $mb Лимит в МБ, уже проверенный.
	 */
	public static function set_max_file_mb( int $mb ): void {
		$stored                = get_option( self::OPTION, array() );
		$stored                = is_array( $stored ) ? $stored : array();
		$stored['max_file_mb'] = $mb;
		update_option( self::OPTION, $stored, false );
	}

	/**
	 * Данные для REST и экрана настроек.
	 *
	 * @return array<string,int>
	 */
	public static function to_array(): array {
		return array(
			'max_file_mb'   => self::max_file_mb(),
			'host_limit_mb' => self::host_limit_mb(),
		);
	}
}
