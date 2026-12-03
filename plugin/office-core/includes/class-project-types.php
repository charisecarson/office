<?php
/**
 * Типы проектов (шаг 9.5, DECISIONS № 478).
 *
 * @package Office\Core
 */

namespace Office\Core;

defined( 'ABSPATH' ) || exit;

// phpcs:disable WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared, WordPress.DB.PreparedSQL.NotPrepared -- свои таблицы, имена из Schema::table().

/**
 * Свой список типов («Сайт» и т. п.): у проекта одна необязательная метка. Статуса у проекта нет, группы не затронуты.
 */
final class Project_Types {

	public const NAME_MAX = 100;
	public const MAX      = 30;
	public const DEFAULTS = array( 'Сайт' );

	/**
	 * Все типы по порядку со счётчиком проектов (вместе с архивными).
	 *
	 * @return list<array{id:int,name:string,position:int,projects:int}>
	 */
	public static function all(): array {
		global $wpdb;
		$table = Schema::table( 'project_types' );
		$nodes = Schema::table( 'nodes' );
		$rows  = $wpdb->get_results(
			"SELECT t.id, t.name, t.position,
				(SELECT COUNT(*) FROM $nodes n WHERE n.type_id = t.id AND n.depth = 0) AS projects
			FROM $table t
			ORDER BY t.position, t.id",
			ARRAY_A
		);
		return array_map(
			static fn( array $row ) => array(
				'id'       => (int) $row['id'],
				'name'     => (string) $row['name'],
				'position' => (int) $row['position'],
				'projects' => (int) $row['projects'],
			),
			$rows ? $rows : array()
		);
	}

	/**
	 * Один тип.
	 *
	 * @param int $id Тип.
	 * @return array{id:int,name:string,position:int,projects:int}|null
	 */
	public static function get( int $id ): ?array {
		foreach ( self::all() as $type ) {
			if ( $type['id'] === $id ) {
				return $type;
			}
		}
		return null;
	}

	/**
	 * Есть ли тип.
	 *
	 * @param int $id Тип.
	 */
	public static function exists( int $id ): bool {
		global $wpdb;
		$table = Schema::table( 'project_types' );
		return (bool) $wpdb->get_var( $wpdb->prepare( "SELECT 1 FROM $table WHERE id = %d", $id ) );
	}

	/**
	 * Название типа или пустая строка.
	 *
	 * @param int|null $id Тип.
	 */
	public static function name( ?int $id ): string {
		if ( ! $id ) {
			return '';
		}
		$type = self::get( $id );
		return $type ? $type['name'] : '';
	}

	/**
	 * Занято ли название другим типом (без учёта регистра: сопоставление таблицы).
	 *
	 * @param string $name      Название.
	 * @param int    $except_id Тип, который не учитывать.
	 */
	public static function name_taken( string $name, int $except_id = 0 ): bool {
		global $wpdb;
		$table = Schema::table( 'project_types' );
		return (bool) $wpdb->get_var( $wpdb->prepare( "SELECT 1 FROM $table WHERE name = %s AND id <> %d LIMIT 1", $name, $except_id ) );
	}

	/**
	 * Новый тип в конце списка.
	 *
	 * @param string $name Проверенное название.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function create( string $name ) {
		global $wpdb;
		$table = Schema::table( 'project_types' );
		if ( (int) $wpdb->get_var( "SELECT COUNT(*) FROM $table" ) >= self::MAX ) {
			return Db::conflict( 'office_too_many', sprintf( 'Типов не больше %d.', self::MAX ) );
		}
		$position = 1 + (int) $wpdb->get_var( "SELECT COALESCE(MAX(position), 0) FROM $table" );
		$ok       = $wpdb->insert(
			$table,
			array(
				'name'     => $name,
				'position' => $position,
			),
			array( '%s', '%d' )
		);
		if ( ! $ok ) {
			return Rest\Base::db_error();
		}
		return self::get( (int) $wpdb->insert_id ) ?? Rest\Base::db_error();
	}

	/**
	 * Переименование.
	 *
	 * @param int    $id   Тип.
	 * @param string $name Проверенное название.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function rename( int $id, string $name ) {
		global $wpdb;
		if ( false === $wpdb->update( Schema::table( 'project_types' ), array( 'name' => $name ), array( 'id' => $id ), array( '%s' ), array( '%d' ) ) ) {
			return Rest\Base::db_error();
		}
		return self::get( $id ) ?? Rest\Base::db_error();
	}

	/**
	 * Удаление: проекты этого типа остаются без типа. Одной транзакцией.
	 *
	 * @param int $id Тип.
	 * @return true|\WP_Error
	 */
	public static function delete( int $id ) {
		if ( ! self::exists( $id ) ) {
			return Rest\Base::not_found( 'Тип не найден.' );
		}
		global $wpdb;
		return Db::transaction(
			static function () use ( $wpdb, $id ) {
				Db::ok( $wpdb->query( $wpdb->prepare( 'UPDATE ' . Schema::table( 'nodes' ) . ' SET type_id = NULL WHERE type_id = %d', $id ) ) );
				Db::ok( $wpdb->delete( Schema::table( 'project_types' ), array( 'id' => $id ), array( '%d' ) ) );
				return true;
			}
		);
	}

	/**
	 * Новый порядок: полный список id без повторов.
	 *
	 * @param int[] $ids Типы в новом порядке.
	 * @return true|\WP_Error
	 */
	public static function reorder( array $ids ) {
		global $wpdb;
		$table    = Schema::table( 'project_types' );
		$existing = array_map( 'intval', $wpdb->get_col( "SELECT id FROM $table" ) );
		$given    = array_map( 'intval', $ids );
		$sorted   = $given;
		sort( $sorted );
		sort( $existing );
		if ( $sorted !== $existing || count( array_unique( $given ) ) !== count( $given ) ) {
			return Db::conflict( 'office_reorder_mismatch', 'Список типов устарел. Обнови страницу.' );
		}
		return Db::transaction(
			static function () use ( $wpdb, $table, $given ) {
				foreach ( $given as $i => $id ) {
					Db::ok( $wpdb->update( $table, array( 'position' => $i + 1 ), array( 'id' => $id ), array( '%d' ), array( '%d' ) ) );
				}
				return true;
			}
		);
	}

	/**
	 * Схема 17: «Сайт». Только если список пуст; существующим проектам тип не ставится (метка необязательная).
	 */
	public static function seed(): void {
		global $wpdb;
		$table = Schema::table( 'project_types' );
		if ( (int) $wpdb->get_var( "SELECT COUNT(*) FROM $table" ) > 0 ) {
			return;
		}
		foreach ( self::DEFAULTS as $i => $name ) {
			$wpdb->insert(
				$table,
				array(
					'name'     => $name,
					'position' => $i + 1,
				),
				array( '%s', '%d' )
			);
		}
	}
}
