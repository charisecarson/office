<?php
/**
 * Категории календаря (шаг 9.2, DECISIONS № 451).
 *
 * @package Office\Core
 */

namespace Office\Core;

defined( 'ABSPATH' ) || exit;

// phpcs:disable WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared, WordPress.DB.PreparedSQL.NotPrepared -- свои таблицы, имена из Schema::table().

/**
 * Свой список категорий: у проекта одна категория (задачи её наследуют), у дела без проекта — своя необязательная.
 * С группами проектов не связаны.
 */
final class Categories {

	public const NAME_MAX = 100;
	public const MAX      = 30;
	public const DEFAULTS = array( 'Работа', 'Моё', 'Спорт', 'Другое' );

	/**
	 * Все категории по порядку со счётчиками проектов (вместе с архивными) и дел.
	 *
	 * @return list<array{id:int,name:string,position:int,projects:int,items:int}>
	 */
	public static function all(): array {
		global $wpdb;
		$table = Schema::table( 'categories' );
		$nodes = Schema::table( 'nodes' );
		$items = Schema::table( 'plan_items' );

		$rows = $wpdb->get_results(
			"SELECT c.id, c.name, c.position,
				(SELECT COUNT(*) FROM $nodes n WHERE n.category_id = c.id AND n.depth = 0) AS projects,
				(SELECT COUNT(*) FROM $items i WHERE i.category_id = c.id) AS items
			FROM $table c
			ORDER BY c.position, c.id",
			ARRAY_A
		);
		return array_map(
			static fn( array $row ) => array(
				'id'       => (int) $row['id'],
				'name'     => (string) $row['name'],
				'position' => (int) $row['position'],
				'projects' => (int) $row['projects'],
				'items'    => (int) $row['items'],
			),
			$rows ? $rows : array()
		);
	}

	/**
	 * Одна категория.
	 *
	 * @param int $id Категория.
	 * @return array{id:int,name:string,position:int,projects:int,items:int}|null
	 */
	public static function get( int $id ): ?array {
		foreach ( self::all() as $category ) {
			if ( $category['id'] === $id ) {
				return $category;
			}
		}
		return null;
	}

	/**
	 * Есть ли категория.
	 *
	 * @param int $id Категория.
	 */
	public static function exists( int $id ): bool {
		global $wpdb;
		$table = Schema::table( 'categories' );
		return (bool) $wpdb->get_var( $wpdb->prepare( "SELECT 1 FROM $table WHERE id = %d", $id ) );
	}

	/**
	 * Первая категория списка: её получает новый проект. Null, если список пуст.
	 */
	public static function first_id(): ?int {
		global $wpdb;
		$table = Schema::table( 'categories' );
		$id    = $wpdb->get_var( "SELECT id FROM $table ORDER BY position, id LIMIT 1" );
		return null === $id ? null : (int) $id;
	}

	/**
	 * Занято ли название другой категорией (без учёта регистра: сопоставление таблицы).
	 *
	 * @param string $name      Название.
	 * @param int    $except_id Категория, которую не учитывать.
	 */
	public static function name_taken( string $name, int $except_id = 0 ): bool {
		global $wpdb;
		$table = Schema::table( 'categories' );
		return (bool) $wpdb->get_var( $wpdb->prepare( "SELECT 1 FROM $table WHERE name = %s AND id <> %d LIMIT 1", $name, $except_id ) );
	}

	/**
	 * Новая категория в конце списка.
	 *
	 * @param string $name Проверенное название.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function create( string $name ) {
		global $wpdb;
		$table = Schema::table( 'categories' );
		if ( (int) $wpdb->get_var( "SELECT COUNT(*) FROM $table" ) >= self::MAX ) {
			return Db::conflict( 'office_too_many', sprintf( 'Категорий не больше %d.', self::MAX ) );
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
	 * @param int    $id   Категория.
	 * @param string $name Проверенное название.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function rename( int $id, string $name ) {
		global $wpdb;
		if ( false === $wpdb->update( Schema::table( 'categories' ), array( 'name' => $name ), array( 'id' => $id ), array( '%s' ), array( '%d' ) ) ) {
			return Rest\Base::db_error();
		}
		return self::get( $id ) ?? Rest\Base::db_error();
	}

	/**
	 * Удаление: проекты и дела этой категории остаются без категории (№ 451). Одной транзакцией.
	 *
	 * @param int $id Категория.
	 * @return true|\WP_Error
	 */
	public static function delete( int $id ) {
		if ( ! self::exists( $id ) ) {
			return Rest\Base::not_found( 'Категория не найдена.' );
		}
		global $wpdb;
		return Db::transaction(
			static function () use ( $wpdb, $id ) {
				Db::ok( $wpdb->query( $wpdb->prepare( 'UPDATE ' . Schema::table( 'nodes' ) . ' SET category_id = NULL WHERE category_id = %d', $id ) ) );
				Db::ok( $wpdb->query( $wpdb->prepare( 'UPDATE ' . Schema::table( 'plan_items' ) . ' SET category_id = NULL WHERE category_id = %d', $id ) ) );
				Db::ok( $wpdb->delete( Schema::table( 'categories' ), array( 'id' => $id ), array( '%d' ) ) );
				return true;
			}
		);
	}

	/**
	 * Новый порядок: полный список id без повторов.
	 *
	 * @param int[] $ids Категории в новом порядке.
	 * @return true|\WP_Error
	 */
	public static function reorder( array $ids ) {
		global $wpdb;
		$table    = Schema::table( 'categories' );
		$existing = array_map( 'intval', $wpdb->get_col( "SELECT id FROM $table" ) );
		$given    = array_map( 'intval', $ids );
		$sorted   = $given;
		sort( $sorted );
		sort( $existing );
		if ( $sorted !== $existing || count( array_unique( $given ) ) !== count( $given ) ) {
			return Db::conflict( 'office_reorder_mismatch', 'Список категорий устарел. Обнови страницу.' );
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
	 * Схема 15: список по умолчанию и «Работа» всем существующим проектам. Только если список пуст.
	 */
	public static function seed(): void {
		global $wpdb;
		$table = Schema::table( 'categories' );
		if ( (int) $wpdb->get_var( "SELECT COUNT(*) FROM $table" ) > 0 ) {
			return;
		}
		$first = 0;
		foreach ( self::DEFAULTS as $i => $name ) {
			$wpdb->insert(
				$table,
				array(
					'name'     => $name,
					'position' => $i + 1,
				),
				array( '%s', '%d' )
			);
			$first = $first ? $first : (int) $wpdb->insert_id;
		}
		if ( $first ) {
			$wpdb->query( $wpdb->prepare( 'UPDATE ' . Schema::table( 'nodes' ) . ' SET category_id = %d WHERE depth = 0 AND category_id IS NULL', $first ) );
		}
	}
}
