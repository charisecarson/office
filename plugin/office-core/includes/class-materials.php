<?php
/**
 * Сбор материалов проекта (шаг 9.5; ТЗ, 11.11).
 *
 * @package Office\Core
 */

namespace Office\Core;

defined( 'ABSPATH' ) || exit;

// phpcs:disable WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared, WordPress.DB.PreparedSQL.NotPrepared -- свои таблицы, имена из Schema::table(), списки id приведены к int.

/**
 * Что нужно получить от клиента: название, пояснение, состояние, файлы. Только для владелицы.
 */
final class Materials {

	public const TITLE_MAX     = 255;
	public const NOTE_MAX      = 1000;
	public const MAX           = 200;
	public const FILES_MAX     = 20;
	public const STATES        = array( 'waiting', 'received', 'replace' );
	public const DEFAULT_STATE = 'waiting';

	/**
	 * Пункт по id.
	 *
	 * @param int $id Пункт.
	 * @return array<string,mixed>|null
	 */
	public static function row( int $id ): ?array {
		global $wpdb;
		$table = Schema::table( 'materials' );
		$row   = $wpdb->get_row( $wpdb->prepare( "SELECT id, project_id, title, note, state, position FROM $table WHERE id = %d", $id ), ARRAY_A );
		return $row ? self::cast( $row ) : null;
	}

	/**
	 * Состояние блока: пункты по порядку с файлами, сколько получено и сколько всего.
	 *
	 * @param int $project_id Проект.
	 * @return array{items:list<array<string,mixed>>,received:int,total:int}
	 */
	public static function for_project( int $project_id ): array {
		global $wpdb;
		$table = Schema::table( 'materials' );
		$rows  = $wpdb->get_results( $wpdb->prepare( "SELECT id, project_id, title, note, state, position FROM $table WHERE project_id = %d ORDER BY position, id", $project_id ), ARRAY_A );
		$rows  = array_map( array( self::class, 'cast' ), $rows ? $rows : array() );
		$files = Files::for_materials( array_column( $rows, 'id' ) );
		$items = array();
		$got   = 0;
		foreach ( $rows as $row ) {
			$got    += 'received' === $row['state'] ? 1 : 0;
			$items[] = array(
				'id'    => $row['id'],
				'title' => $row['title'],
				'note'  => $row['note'],
				'state' => $row['state'],
				'files' => $files[ $row['id'] ] ?? array(),
			);
		}
		return array(
			'items'    => $items,
			'received' => $got,
			'total'    => count( $items ),
		);
	}

	/**
	 * Новый пункт в конце списка.
	 *
	 * @param int    $project_id Проект.
	 * @param string $title      Проверенное название.
	 * @param string $note       Проверенное пояснение.
	 * @param string $state      Состояние.
	 * @return array<string,mixed>|\WP_Error Состояние блока с ключом `id` нового пункта.
	 */
	public static function create( int $project_id, string $title, string $note, string $state ) {
		global $wpdb;
		$table = Schema::table( 'materials' );
		if ( (int) $wpdb->get_var( $wpdb->prepare( "SELECT COUNT(*) FROM $table WHERE project_id = %d", $project_id ) ) >= self::MAX ) {
			return Db::conflict( 'office_too_many', sprintf( 'Пунктов не больше %d.', self::MAX ) );
		}
		$position = 1 + (int) $wpdb->get_var( $wpdb->prepare( "SELECT COALESCE(MAX(position), 0) FROM $table WHERE project_id = %d", $project_id ) );
		$now      = Schema::now();
		$ok       = $wpdb->insert(
			$table,
			array(
				'project_id' => $project_id,
				'title'      => $title,
				'note'       => $note,
				'state'      => $state,
				'position'   => $position,
				'created_at' => $now,
				'updated_at' => $now,
			),
			array( '%d', '%s', '%s', '%s', '%d', '%s', '%s' )
		);
		if ( ! $ok ) {
			return Rest\Base::db_error();
		}
		$id = (int) $wpdb->insert_id;
		Nodes::touch( $project_id );
		return array( 'id' => $id ) + self::for_project( $project_id );
	}

	/**
	 * Правка пункта: переданные поля.
	 *
	 * @param array<string,mixed> $row    Пункт до правки.
	 * @param array<string,mixed> $fields Проверенные поля: title, note, state.
	 * @return array<string,mixed>|\WP_Error Состояние блока.
	 */
	public static function update( array $row, array $fields ) {
		global $wpdb;
		$data    = array();
		$formats = array();
		foreach ( array( 'title', 'note', 'state' ) as $key ) {
			if ( array_key_exists( $key, $fields ) ) {
				$data[ $key ] = $fields[ $key ];
				$formats[]    = '%s';
			}
		}
		if ( ! $data ) {
			return Db::bad( 'office_nothing', 'Нечего сохранять.' );
		}
		$data['updated_at'] = Schema::now();
		$formats[]          = '%s';
		if ( false === $wpdb->update( Schema::table( 'materials' ), $data, array( 'id' => $row['id'] ), $formats, array( '%d' ) ) ) {
			return Rest\Base::db_error();
		}
		Nodes::touch( $row['project_id'] );
		return self::for_project( $row['project_id'] );
	}

	/**
	 * Удаляет пункт вместе с файлами (запись и файл на диске).
	 *
	 * @param array<string,mixed> $row Пункт.
	 * @return array<string,mixed>|\WP_Error Состояние блока.
	 */
	public static function delete( array $row ) {
		global $wpdb;
		$files  = Schema::table( 'files' );
		$tokens = $wpdb->get_col( $wpdb->prepare( "SELECT token FROM $files WHERE material_id = %d", $row['id'] ) );
		$done   = Db::transaction(
			static function () use ( $wpdb, $files, $row ) {
				Db::ok( $wpdb->delete( $files, array( 'material_id' => $row['id'] ), array( '%d' ) ) );
				Db::ok( $wpdb->delete( Schema::table( 'materials' ), array( 'id' => $row['id'] ), array( '%d' ) ) );
				return true;
			}
		);
		if ( is_wp_error( $done ) ) {
			return $done;
		}
		Files::unlink_tokens( $tokens ? $tokens : array() );
		Nodes::touch( $row['project_id'] );
		return self::for_project( $row['project_id'] );
	}

	/**
	 * Новый порядок: полный список id проекта без повторов.
	 *
	 * @param int   $project_id Проект.
	 * @param int[] $ids        Пункты в новом порядке.
	 * @return array<string,mixed>|\WP_Error Состояние блока.
	 */
	public static function reorder( int $project_id, array $ids ) {
		global $wpdb;
		$table    = Schema::table( 'materials' );
		$existing = array_map( 'intval', $wpdb->get_col( $wpdb->prepare( "SELECT id FROM $table WHERE project_id = %d", $project_id ) ) );
		$given    = array_map( 'intval', $ids );
		$sorted   = $given;
		sort( $sorted );
		sort( $existing );
		if ( $sorted !== $existing || count( array_unique( $given ) ) !== count( $given ) ) {
			return Db::conflict( 'office_reorder_mismatch', 'Список устарел. Обнови страницу.' );
		}
		$done = Db::transaction(
			static function () use ( $wpdb, $table, $given ) {
				foreach ( $given as $i => $id ) {
					Db::ok( $wpdb->update( $table, array( 'position' => $i + 1 ), array( 'id' => $id ), array( '%d' ), array( '%d' ) ) );
				}
				return true;
			}
		);
		return is_wp_error( $done ) ? $done : self::for_project( $project_id );
	}

	/**
	 * Пункты удаляемого проекта. Внутри транзакции; файлы удаляет общий запрос по `project_id`, токены — вызывающий.
	 *
	 * @param int $project_id Проект.
	 * @throws Db_Failure Если запрос не выполнился.
	 */
	public static function delete_for_project( int $project_id ): void {
		global $wpdb;
		Db::ok( $wpdb->delete( Schema::table( 'materials' ), array( 'project_id' => $project_id ), array( '%d' ) ) );
	}

	/**
	 * Типы полей строки.
	 *
	 * @param array<string,mixed> $row Строка из базы.
	 * @return array<string,mixed>
	 */
	private static function cast( array $row ): array {
		return array(
			'id'         => (int) $row['id'],
			'project_id' => (int) $row['project_id'],
			'title'      => (string) $row['title'],
			'note'       => (string) $row['note'],
			'state'      => in_array( $row['state'], self::STATES, true ) ? (string) $row['state'] : self::DEFAULT_STATE,
			'position'   => (int) $row['position'],
		);
	}
}
