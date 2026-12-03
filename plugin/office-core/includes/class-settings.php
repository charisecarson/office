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

	/** Части блока «Сегодня» и экраны, где он стоит (ТЗ, 11.4): ключ => включено по умолчанию. */
	public const TODAY_PARTS   = array(
		'now'    => true,
		'plan'   => true,
		'missed' => true,
	);
	public const TODAY_SCREENS = array(
		'project'  => true,
		'task'     => true,
		'board'    => true,
		'projects' => true,
	);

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
	 * `today_parts` — что показывает блок «Сегодня», `today_screens` — на каких экранах он стоит (`board` — канбан и
	 * информация проекта), `reminders` — напоминания о начале блока (ТЗ, 11.4).
	 *
	 * @return array{limits_min:list<int>,reserve_min:int,today_parts:array<string,bool>,today_screens:array<string,bool>,reminders:bool}
	 */
	public static function calendar(): array {
		$stored = get_option( self::OPTION, array() );
		$saved  = is_array( $stored ) && is_array( $stored['calendar'] ?? null ) ? $stored['calendar'] : array();
		$limits = array();
		foreach ( self::DEFAULT_LIMITS as $i => $default ) {
			$limits[] = isset( $saved['limits_min'][ $i ] ) ? max( 0, min( self::DAY_MIN, (int) $saved['limits_min'][ $i ] ) ) : $default;
		}
		$flags = static function ( array $defaults, mixed $stored ): array {
			$out = array();
			foreach ( $defaults as $key => $default ) {
				$out[ $key ] = is_array( $stored ) && isset( $stored[ $key ] ) ? (bool) $stored[ $key ] : $default;
			}
			return $out;
		};
		return array(
			'limits_min'    => $limits,
			'reserve_min'   => max( 0, min( self::DAY_MIN, (int) ( $saved['reserve_min'] ?? 0 ) ) ),
			'today_parts'   => $flags( self::TODAY_PARTS, $saved['today_parts'] ?? null ),
			'today_screens' => $flags( self::TODAY_SCREENS, $saved['today_screens'] ?? null ),
			'reminders'     => (bool) ( $saved['reminders'] ?? true ),
		);
	}

	/**
	 * Сохраняет календарь: можно прислать только часть ключей. Резерв не больше самого маленького лимита рабочего
	 * дня (№ 440). У `today_parts` и `today_screens` можно прислать часть флажков: остальные не меняются.
	 *
	 * @param mixed $input `limits_min` (семь чисел), `reserve_min`, `today_parts`, `today_screens`, `reminders`.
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
		foreach ( array( 'today_parts' => self::TODAY_PARTS, 'today_screens' => self::TODAY_SCREENS ) as $key => $known ) {
			if ( ! array_key_exists( $key, $input ) ) {
				continue;
			}
			$flags = $input[ $key ];
			if ( ! is_array( $flags ) || ! $flags || array_diff_key( $flags, $known ) || array_filter( $flags, static fn( $v ) => ! is_bool( $v ) ) ) {
				return Db::bad( 'office_bad_calendar', '«Сегодня»: флажки true или false с ключами ' . implode( ', ', array_keys( $known ) ) . '.' );
			}
			$current[ $key ] = array_merge( $current[ $key ], $flags );
		}
		if ( array_key_exists( 'reminders', $input ) ) {
			if ( ! is_bool( $input['reminders'] ) ) {
				return Db::bad( 'office_bad_calendar', 'Напоминания: true или false.' );
			}
			$current['reminders'] = $input['reminders'];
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
