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
 * Список разделов хранится одной опцией (`office_ref_sections` у справочника, `office_project_sections_{id}` у проекта; autoload=false).
 * В карточке лежит номер раздела (`notes.section_id`, 0 — без раздела).
 * Раздел только группирует карточки: тип карточки и фильтр по типу от него не зависят.
 */
final class Sections {

	private const OPTION         = 'office_ref_sections';
	private const PROJECT_PREFIX = 'office_project_sections_';
	public const MAX             = 30;
	public const NAME_MAX        = 40;

	/**
	 * Имя опции: общая для справочника или отдельная для проекта.
	 *
	 * @param int|null $project_id Проект или null (справочник).
	 */
	private static function option( ?int $project_id ): string {
		return null === $project_id ? self::OPTION : self::PROJECT_PREFIX . $project_id;
	}

	/**
	 * Ключ сравнения названий разделов (без учёта регистра и ё/е).
	 *
	 * @param string $name Название.
	 */
	public static function key( string $name ): string {
		return str_replace( 'ё', 'е', mb_strtolower( $name ) );
	}

	/**
	 * Сохранённое состояние.
	 *
	 * @param int|null $project_id Проект или null (справочник).
	 * @return array{items:list<array{id:int,name:string}>,next:int}
	 */
	private static function stored( ?int $project_id = null ): array {
		$raw   = get_option( self::option( $project_id ), array() );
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
	 * @param int|null $project_id Проект или null (справочник).
	 * @return list<array{id:int,name:string}>
	 */
	public static function all( ?int $project_id = null ): array {
		return self::stored( $project_id )['items'];
	}

	/**
	 * Есть ли такой раздел (0 — «без раздела» — есть всегда).
	 *
	 * @param int      $id         Номер раздела.
	 * @param int|null $project_id Проект или null (справочник).
	 */
	public static function exists( int $id, ?int $project_id = null ): bool {
		return 0 === $id || in_array( $id, array_column( self::all( $project_id ), 'id' ), true );
	}

	/**
	 * Разделы с числом карточек и число карточек без раздела.
	 *
	 * @param int|null $project_id Проект или null (справочник).
	 * @return array{sections:list<array{id:int,name:string,count:int}>,unsectioned:int}
	 */
	public static function with_counts( ?int $project_id = null ): array {
		global $wpdb;
		$table  = Schema::table( 'notes' );
		$rows   = null === $project_id
			? $wpdb->get_results( "SELECT section_id, COUNT(*) AS n FROM $table WHERE scope = 'reference' GROUP BY section_id", ARRAY_A )
			: $wpdb->get_results( $wpdb->prepare( "SELECT section_id, COUNT(*) AS n FROM $table WHERE scope = 'wall' AND project_id = %d GROUP BY section_id", $project_id ), ARRAY_A );
		$counts = array();
		foreach ( $rows ? $rows : array() as $row ) {
			$counts[ (int) $row['section_id'] ] = (int) $row['n'];
		}
		$sections = array();
		foreach ( self::all( $project_id ) as $item ) {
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
	 * @param mixed    $items      Список `{id?, name}` в новом порядке.
	 * @param int|null $project_id Проект или null (справочник).
	 * @return array{sections:list<array{id:int,name:string,count:int}>,unsectioned:int}|\WP_Error
	 */
	public static function replace( mixed $items, ?int $project_id = null ) {
		if ( null !== $project_id ) {
			$node = Wall::target( $project_id );
			if ( is_wp_error( $node ) ) {
				return $node;
			}
		}
		if ( ! is_array( $items ) ) {
			return Db::bad( 'office_bad_sections', 'Список разделов не разобран.' );
		}
		if ( count( $items ) > self::MAX ) {
			return Db::bad( 'office_too_many_sections', 'Разделов не больше ' . self::MAX . '.' );
		}
		$state = self::stored( $project_id );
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
			$key = self::key( $name );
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
			if ( null === $project_id ) {
				$wpdb->query( "UPDATE $table SET section_id = 0 WHERE scope = 'reference' AND section_id IN ($in)" );
			} else {
				$wpdb->query( $wpdb->prepare( "UPDATE $table SET section_id = 0 WHERE scope = 'wall' AND project_id = %d AND section_id IN ($in)", $project_id ) );
			}
		}
		update_option(
			self::option( $project_id ),
			array(
				'items' => $out,
				'next'  => $next,
			),
			false
		);
		if ( null !== $project_id ) {
			Nodes::touch( $project_id );
		}
		return self::with_counts( $project_id );
	}

	/**
	 * Находит или создаёт разделы проекта по названиям (для импорта). Лишние сверх MAX не создаются.
	 *
	 * @param int          $project_id Проект.
	 * @param list<string> $names      Названия разделов.
	 * @return array<string,int> Ключ (Sections::key) => id раздела.
	 */
	public static function ensure_names( int $project_id, array $names ): array {
		$state   = self::stored( $project_id );
		$items   = $state['items'];
		$next    = $state['next'];
		$map     = array();
		$changed = false;

		foreach ( $items as $item ) {
			$map[ self::key( $item['name'] ) ] = $item['id'];
		}
		foreach ( $names as $raw ) {
			$name = Text::line( $raw );
			if ( '' === $name || Text::length( $name ) > self::NAME_MAX ) {
				continue;
			}
			$key = self::key( $name );
			if ( isset( $map[ $key ] ) ) {
				continue;
			}
			if ( count( $items ) >= self::MAX ) {
				continue;
			}
			$id          = $next++;
			$items[]     = array(
				'id'   => $id,
				'name' => $name,
			);
			$map[ $key ] = $id;
			$changed     = true;
		}
		if ( $changed ) {
			update_option(
				self::option( $project_id ),
				array(
					'items' => $items,
					'next'  => $next,
				),
				false
			);
		}
		return $map;
	}

	/**
	 * Удаляет опцию разделов проекта при окончательном удалении проекта.
	 *
	 * @param int $project_id Проект.
	 */
	public static function delete_for_project( int $project_id ): void {
		delete_option( self::option( $project_id ) );
	}
}
