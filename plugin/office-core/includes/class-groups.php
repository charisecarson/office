<?php
/**
 * Группы проектов.
 *
 * @package Office\Core
 */

namespace Office\Core;

defined( 'ABSPATH' ) || exit;

// phpcs:disable WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- свои таблицы, имена из Schema::table().

/**
 * Запросы к таблице groups.
 */
final class Groups {

	public const NAME_MAX = 100;

	/**
	 * Все группы по порядку со счётчиками проектов.
	 *
	 * @return list<array{id:int,name:string,position:int,projects:int,total:int}>
	 */
	public static function all(): array {
		global $wpdb;
		$groups = Schema::table( 'groups' );
		$nodes  = Schema::table( 'nodes' );

		$rows = $wpdb->get_results(
			"SELECT g.id, g.name, g.position,
				COUNT(n.id) AS total,
				COALESCE(SUM(n.is_archived = 0), 0) AS projects
			FROM $groups g
			LEFT JOIN $nodes n ON n.group_id = g.id AND n.depth = 0
			GROUP BY g.id, g.name, g.position
			ORDER BY g.position, g.id",
			ARRAY_A
		);

		return array_map( array( self::class, 'shape' ), $rows ? $rows : array() );
	}

	/**
	 * Одна группа.
	 *
	 * @param int $id Группа.
	 * @return array{id:int,name:string,position:int,projects:int,total:int}|null
	 */
	public static function get( int $id ): ?array {
		foreach ( self::all() as $group ) {
			if ( $group['id'] === $id ) {
				return $group;
			}
		}
		return null;
	}

	/**
	 * Есть ли группа.
	 *
	 * @param int $id Группа.
	 */
	public static function exists( int $id ): bool {
		global $wpdb;
		$table = Schema::table( 'groups' );
		return (bool) $wpdb->get_var( $wpdb->prepare( "SELECT 1 FROM $table WHERE id = %d", $id ) );
	}

	/**
	 * Занято ли название другой группой. Сравнение без учёта регистра (сопоставление таблицы).
	 *
	 * @param string $name       Название.
	 * @param int    $except_id  Группа, которую не учитывать.
	 */
	public static function name_taken( string $name, int $except_id = 0 ): bool {
		global $wpdb;
		$table = Schema::table( 'groups' );
		return (bool) $wpdb->get_var(
			$wpdb->prepare( "SELECT 1 FROM $table WHERE name = %s AND id <> %d LIMIT 1", $name, $except_id )
		);
	}

	/**
	 * Создаёт группу в конце списка.
	 *
	 * @param string $name Проверенное название.
	 * @return array{id:int,name:string,position:int,projects:int,total:int}|\WP_Error
	 */
	public static function create( string $name ) {
		global $wpdb;
		$table    = Schema::table( 'groups' );
		$position = (int) $wpdb->get_var( "SELECT COALESCE(MAX(position), 0) FROM $table" ) + 1;

		$ok = $wpdb->insert(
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
	 * Переименовывает группу.
	 *
	 * @param int    $id   Группа.
	 * @param string $name Проверенное название.
	 * @return array{id:int,name:string,position:int,projects:int,total:int}|\WP_Error
	 */
	public static function rename( int $id, string $name ) {
		global $wpdb;
		$ok = $wpdb->update( Schema::table( 'groups' ), array( 'name' => $name ), array( 'id' => $id ), array( '%s' ), array( '%d' ) );
		if ( false === $ok ) {
			return Rest\Base::db_error();
		}
		return self::get( $id ) ?? Rest\Base::db_error();
	}

	/**
	 * Удаляет пустую группу. В группе с проектами, в том числе архивными, — отказ.
	 *
	 * @param int $id Группа.
	 * @return true|\WP_Error
	 */
	public static function delete( int $id ) {
		global $wpdb;
		$group = self::get( $id );
		if ( ! $group ) {
			return Rest\Base::not_found( 'Группа не найдена.' );
		}
		if ( $group['total'] > 0 ) {
			return new \WP_Error(
				'office_group_not_empty',
				'В группе есть проекты, в том числе в архиве. Перенеси их в другую группу.',
				array( 'status' => 409 )
			);
		}
		if ( false === $wpdb->delete( Schema::table( 'groups' ), array( 'id' => $id ), array( '%d' ) ) ) {
			return Rest\Base::db_error();
		}
		return true;
	}

	/**
	 * Новый порядок. Нужен полный список id без повторов.
	 *
	 * @param int[] $ids    Группы в новом порядке.
	 * @return true|\WP_Error
	 */
	public static function reorder( array $ids ) {
		global $wpdb;
		$table    = Schema::table( 'groups' );
		$existing = array_map( 'intval', $wpdb->get_col( "SELECT id FROM $table" ) );

		$given  = array_map( 'intval', $ids );
		$sorted = $given;
		sort( $sorted );
		sort( $existing );
		if ( $sorted !== $existing || count( array_unique( $given ) ) !== count( $given ) ) {
			return new \WP_Error(
				'office_reorder_mismatch',
				'Список групп устарел. Обнови страницу.',
				array( 'status' => 409 )
			);
		}

		$wpdb->query( 'START TRANSACTION' );
		foreach ( $given as $i => $id ) {
			if ( false === $wpdb->update( $table, array( 'position' => $i + 1 ), array( 'id' => $id ), array( '%d' ), array( '%d' ) ) ) {
				$wpdb->query( 'ROLLBACK' );
				return Rest\Base::db_error();
			}
		}
		$wpdb->query( 'COMMIT' );
		return true;
	}

	/**
	 * Приводит строку из базы к типам.
	 *
	 * @param array<string,mixed> $row Строка.
	 * @return array{id:int,name:string,position:int,projects:int,total:int}
	 */
	private static function shape( array $row ): array {
		return array(
			'id'       => (int) $row['id'],
			'name'     => (string) $row['name'],
			'position' => (int) $row['position'],
			'projects' => (int) $row['projects'],
			'total'    => (int) $row['total'],
		);
	}
}
