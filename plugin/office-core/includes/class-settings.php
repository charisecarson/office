<?php
/**
 * Настройки плагина.
 *
 * @package Office\Core
 */

namespace Office\Core;

defined( 'ABSPATH' ) || exit;

/**
 * Лимит размера файла, письма о комментариях, календарь (лимиты часов по дням недели и резерв).
 */
final class Settings {

	private const OPTION      = 'office_settings';
	public const DEFAULT_MB   = 20;
	private const BYTES_IN_MB = 1048576;

	/** Лимит дня по умолчанию: 6 часов в будни, 0 в выходные (ТЗ, 11.4). С понедельника. */
	public const DEFAULT_LIMITS = array( 360, 360, 360, 360, 360, 0, 0 );
	public const DAY_MIN        = 1440;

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
	 * Письма владелице о комментариях клиентов: включены ли.
	 *
	 * @param bool $on Включить или выключить.
	 */
	public static function set_comment_mail( bool $on ): void {
		update_option( 'office_comment_mail', $on ? '1' : '0', false );
	}

	/**
	 * Календарь: лимит минут на каждый день недели (с понедельника; 0 — выходной) и резерв минут в день.
	 *
	 * @return array{limits_min:list<int>,reserve_min:int}
	 */
	public static function calendar(): array {
		$stored = get_option( self::OPTION, array() );
		$saved  = is_array( $stored ) && is_array( $stored['calendar'] ?? null ) ? $stored['calendar'] : array();
		$limits = array();
		foreach ( self::DEFAULT_LIMITS as $i => $default ) {
			$limits[] = isset( $saved['limits_min'][ $i ] ) ? max( 0, min( self::DAY_MIN, (int) $saved['limits_min'][ $i ] ) ) : $default;
		}
		return array(
			'limits_min'  => $limits,
			'reserve_min' => max( 0, min( self::DAY_MIN, (int) ( $saved['reserve_min'] ?? 0 ) ) ),
		);
	}

	/**
	 * Сохраняет календарь: можно прислать только лимиты или только резерв. Резерв не больше самого маленького
	 * лимита рабочего дня (№ 440).
	 *
	 * @param mixed $input `limits_min` (семь чисел) и/или `reserve_min`.
	 * @return true|\WP_Error
	 */
	public static function set_calendar( mixed $input ) {
		$input   = is_array( $input ) ? $input : array();
		$current = self::calendar();
		$minutes = static fn( mixed $v ): ?int => is_numeric( $v ) && (int) $v == $v && (int) $v >= 0 && (int) $v <= self::DAY_MIN ? (int) $v : null; // phpcs:ignore Universal.Operators.StrictComparisons.LooseEqual -- «60» и 60 равны, «60.5» — нет.

		if ( array_key_exists( 'limits_min', $input ) ) {
			$limits = is_array( $input['limits_min'] ) ? array_values( $input['limits_min'] ) : array();
			$limits = array_map( $minutes, $limits );
			if ( 7 !== count( $limits ) || in_array( null, $limits, true ) ) {
				return Db::bad( 'office_bad_calendar', 'Лимиты: семь чисел, от 0 до 24 часов на день.' );
			}
			$current['limits_min'] = $limits;
		}
		if ( array_key_exists( 'reserve_min', $input ) ) {
			$reserve = $minutes( $input['reserve_min'] );
			if ( null === $reserve ) {
				return Db::bad( 'office_bad_calendar', 'Резерв: от 0 до 24 часов.' );
			}
			$current['reserve_min'] = $reserve;
		}
		$working = array_filter( $current['limits_min'] );
		if ( $working && $current['reserve_min'] > min( $working ) ) {
			return Db::bad( 'office_bad_calendar', 'Резерв не может быть больше лимита рабочего дня.' );
		}

		$stored             = get_option( self::OPTION, array() );
		$stored             = is_array( $stored ) ? $stored : array();
		$stored['calendar'] = $current;
		update_option( self::OPTION, $stored, false );
		return true;
	}

	/**
	 * Данные для REST и экрана настроек.
	 *
	 * @return array<string,mixed>
	 */
	public static function to_array(): array {
		return array(
			'max_file_mb'   => self::max_file_mb(),
			'host_limit_mb' => self::host_limit_mb(),
			'comment_mail'  => Comment_Mail::owner_enabled(),
			'calendar'      => self::calendar(),
		);
	}
}
