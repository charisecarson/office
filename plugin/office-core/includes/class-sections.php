<?php
/**
 * Разделы справочника: свои, создаются, переименовываются и удаляются владелицей (ТЗ, 3.3, экран 9).
 *
 * @package Office\Core
 */

namespace Office\Core;

defined( 'ABSPATH' ) || exit;

// phpcs:disable WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- свои таблицы, имена из Schema::table().

/**
 * Список разделов хранится одной опцией, в карточке справочника лежит номер раздела (`notes.section_id`, 0 — без раздела).
 * Раздел только группирует карточки: тип карточки и фильтр по типу от него не зависят.
 */
final class Sections {

	private const OPTION  = 'office_ref_sections';
	public const MAX      = 30;
	public const NAME_MAX = 40;

	/**
	 * Сохранённое состояние.
	 *
	 * @return array{items:list<array{id:int,name:string}>,next:int}
	 */
	private static function stored(): array {
		$raw   = get_option( self::OPTION, array() );
		$raw   = is_array( $raw ) ? $raw : array();
		$items = array();
		foreach ( is_array( $raw['items'] ?? null ) ? $raw['items'] : array() as $item ) {
			if ( is_array( $item ) && isset( $item['id'], $item['name'] ) ) {
				$items[] = array(
					'id'   => (int) $item['id'],
					'name' => (string) $item['name'],
				);
			}
		}
		return array(
			'items' => $items,
			'next'  => max( 1, (int) ( $raw['next'] ?? 1 ) ),
		);
	}

	/**
	 * Разделы в порядке показа.
	 *
	 * @return list<array{id:int,name:string}>
	 */
	public static function all(): array {
		return self::stored()['items'];
	}

	/**
	 * Есть ли такой раздел (0 — «без раздела» — есть всегда).
	 *
	 * @param int $id Номер раздела.
	 */
	public static function exists( int $id ): bool {
		return 0 === $id || in_array( $id, array_column( self::all(), 'id' ), true );
	}

	/**
	 * Разделы с числом карточек и число карточек без раздела.
	 *
	 * @return array{sections:list<array{id:int,name:string,count:int}>,unsectioned:int}
	 */
	public static function with_counts(): array {
		global $wpdb;
		$table  = Schema::table( 'notes' );
		$rows   = $wpdb->get_results( "SELECT section_id, COUNT(*) AS n FROM $table WHERE scope = 'reference' GROUP BY section_id", ARRAY_A );
		$counts = array();
		foreach ( $rows ? $rows : array() as $row ) {
			$counts[ (int) $row['section_id'] ] = (int) $row['n'];
		}
		$sections = array();
		foreach ( self::all() as $item ) {
			$sections[] = $item + array( 'count' => $counts[ $item['id'] ] ?? 0 );
		}
		return array(
			'sections'    => $sections,
			'unsectioned' => $counts[0] ?? 0,
		);
	}

	/**
	 * Заменяет список целиком: новые без `id` получают номер, пропавшие удаляются, их карточки остаются без раздела.
	 *
	 * @param mixed $items Список `{id?, name}` в новом порядке.
	 * @return array{sections:list<array{id:int,name:string,count:int}>,unsectioned:int}|\WP_Error
	 */
	public static function replace( mixed $items ) {
		if ( ! is_array( $items ) ) {
			return Db::bad( 'office_bad_sections', 'Список разделов не разобран.' );
		}
		if ( count( $items ) > self::MAX ) {
			return Db::bad( 'office_too_many_sections', 'Разделов не больше ' . self::MAX . '.' );
		}
		$state = self::stored();
		$known = array_column( $state['items'], 'id' );
		$next  = $state['next'];
		$out   = array();
		$seen  = array();
		$used  = array();

		foreach ( $items as $item ) {
			if ( ! is_array( $item ) ) {
				return Db::bad( 'office_bad_sections', 'Раздел не разобран.' );
			}
			$name = Text::line( $item['name'] ?? '' );
			if ( '' === $name || Text::length( $name ) > self::NAME_MAX ) {
				return Db::bad( 'office_bad_section_name', 'Название раздела: от 1 до ' . self::NAME_MAX . ' знаков.' );
			}
			$key = str_replace( 'ё', 'е', mb_strtolower( $name ) );
			if ( isset( $seen[ $key ] ) ) {
				return Db::bad( 'office_dup_section', 'Раздел «' . $name . '» уже есть.' );
			}
			$seen[ $key ] = true;

			$id = isset( $item['id'] ) ? (int) $item['id'] : 0;
			if ( $id ) {
				if ( ! in_array( $id, $known, true ) || isset( $used[ $id ] ) ) {
					return Db::conflict( 'office_stale', 'Список разделов изменился. Обнови страницу.' );
				}
			} else {
				$id = $next;
				++$next;
			}
			$used[ $id ] = true;
			$out[]       = array(
				'id'   => $id,
				'name' => $name,
			);
		}

		$removed = array_values( array_diff( $known, array_keys( $used ) ) );
		if ( $removed ) {
			global $wpdb;
			$table = Schema::table( 'notes' );
			$in    = implode( ',', array_map( 'intval', $removed ) );
			$wpdb->query( "UPDATE $table SET section_id = 0 WHERE scope = 'reference' AND section_id IN ($in)" );
		}
		update_option(
			self::OPTION,
			array(
				'items' => $out,
				'next'  => $next,
			),
			false
		);
		return self::with_counts();
	}
}
