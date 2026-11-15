<?php
/**
 * Доска промтов задачи: пункты с текстом промта, отметками «запущен» и «улучшен», ссылкой на чат и заметкой.
 *
 * @package Office\Core
 */

namespace Office\Core;

defined( 'ABSPATH' ) || exit;

// phpcs:disable WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- своя таблица, имя из Schema::table(), списки id приведены к int.

/**
 * Пункты принадлежат задаче или подзадаче. Текст промта — простой текст: хранится как набран, экранируется при выводе.
 * Доска открыта только office_manage: клиенту её нет ни на экране, ни в REST.
 */
final class Prompts {

	public const KINDS     = array( 'common', 'private', 'extra' );
	public const TITLE_MAX = 255;
	public const TEXT_MAX  = 100000;
	public const NOTE_MAX  = 2000;
	public const URL_MAX   = 2000;
	public const MAX_ITEMS = 300;

	private const COLS = 'id, node_id, kind, title, text, is_used, used_at, is_improved, improved_at, chat_url, note, position, created_at, updated_at';

	/**
	 * Пункт: строка из базы.
	 *
	 * @param int $id Пункт.
	 * @return array<string,mixed>|null
	 */
	public static function row( int $id ): ?array {
		global $wpdb;
		$table = Schema::table( 'prompt_items' );
		$cols  = self::COLS;
		$row   = $wpdb->get_row( $wpdb->prepare( "SELECT $cols FROM $table WHERE id = %d", $id ), ARRAY_A );
		return $row ? self::cast( $row ) : null;
	}

	/**
	 * Узел, которому можно вести доску: задача или подзадача не в архиве.
	 *
	 * @param int $node_id Узел.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function target( int $node_id ) {
		$node = Nodes::row( $node_id );
		if ( ! $node ) {
			return Rest\Base::not_found( 'Задача не найдена. Обнови страницу.' );
		}
		if ( $node['depth'] < 2 ) {
			return Db::bad( 'office_bad_target', 'Доска промтов есть только у задач и подзадач.' );
		}
		if ( Nodes::is_hidden( $node ) ) {
			return Db::conflict( 'office_archived', 'Это в архиве. Сначала верни.' );
		}
		return $node;
	}

	/**
	 * Пункты доски узла по порядку.
	 *
	 * @param int $node_id Узел.
	 * @return list<array<string,mixed>>
	 */
	public static function for_node( int $node_id ): array {
		global $wpdb;
		$table = Schema::table( 'prompt_items' );
		$cols  = self::COLS;
		$rows  = $wpdb->get_results( $wpdb->prepare( "SELECT $cols FROM $table WHERE node_id = %d ORDER BY position, id", $node_id ), ARRAY_A );
		return array_map( static fn( $r ) => self::shape( self::cast( $r ) ), $rows ? $rows : array() );
	}

	/**
	 * Пункты всех досок проекта по узлам. Для экспорта.
	 *
	 * @param int $project_id Проект.
	 * @return array<int,list<array<string,mixed>>>
	 */
	public static function for_project( int $project_id ): array {
		global $wpdb;
		$table = Schema::table( 'prompt_items' );
		$nodes = Schema::table( 'nodes' );
		$rows  = $wpdb->get_results(
			$wpdb->prepare(
				"SELECT p.id, p.node_id, p.kind, p.title, p.text, p.is_used, p.used_at, p.is_improved, p.improved_at, p.chat_url, p.note, p.position, p.created_at, p.updated_at
				FROM $table p JOIN $nodes n ON n.id = p.node_id
				WHERE n.project_id = %d AND n.has_board = 1
				ORDER BY p.position, p.id",
				$project_id
			),
			ARRAY_A
		);
		$out   = array();
		foreach ( $rows ? $rows : array() as $row ) {
			$row                      = self::cast( $row );
			$out[ $row['node_id'] ][] = self::shape( $row );
		}
		return $out;
	}

	/**
	 * Новый пункт в конце доски. Узел получает признак доски.
	 *
	 * @param int                 $node_id Узел.
	 * @param array<string,mixed> $fields  kind, title, text; уже нормализованы.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function create( int $node_id, array $fields ) {
		$node = self::target( $node_id );
		if ( is_wp_error( $node ) ) {
			return $node;
		}
		global $wpdb;
		$table = Schema::table( 'prompt_items' );
		$count = (int) $wpdb->get_var( $wpdb->prepare( "SELECT COUNT(*) FROM $table WHERE node_id = %d", $node_id ) );
		if ( $count >= self::MAX_ITEMS ) {
			return Db::conflict( 'office_too_many', sprintf( 'На доске не больше %d промтов.', self::MAX_ITEMS ) );
		}

		$result = Db::transaction(
			static function () use ( $wpdb, $table, $node, $fields ) {
				$now = Schema::now();
				Db::ok(
					$wpdb->insert(
						$table,
						array(
							'node_id'    => $node['id'],
							'kind'       => $fields['kind'],
							'title'      => $fields['title'],
							'text'       => $fields['text'],
							'note'       => '',
							'position'   => self::tail( $node['id'] ),
							'created_at' => $now,
							'updated_at' => $now,
						)
					)
				);
				$id = (int) $wpdb->insert_id;
				if ( ! $node['has_board'] ) {
					Db::ok( $wpdb->update( Schema::table( 'nodes' ), array( 'has_board' => 1 ), array( 'id' => $node['id'] ), array( '%d' ), array( '%d' ) ) );
				}
				Nodes::touch( $node['project_id'] );
				return $id;
			}
		);
		if ( is_wp_error( $result ) ) {
			return $result;
		}
		return self::get( (int) $result ) ?? Rest\Base::db_error();
	}

	/**
	 * Правка пункта. Снятие «запущен» снимает и «улучшен»; «улучшен» без «запущен» ставит оба. Дата ставится при смене отметки.
	 * Название, текст и заметка правятся только с версией (updated_at): если на сервере она новее — 409 с текущим пунктом.
	 * Версию меняют только эти три поля; отметки, ссылка, вид и порядок её не трогают.
	 *
	 * @param int                 $id       Пункт.
	 * @param array<string,mixed> $fields   kind, title, text, used, improved, chat_url, note; уже нормализованы.
	 * @param string|null         $expected updated_at клиента (DATETIME в UTC) или null.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function update( int $id, array $fields, ?string $expected = null ) {
		$item = self::row( $id );
		if ( ! $item ) {
			return Rest\Base::not_found( 'Промт не найден. Обнови страницу.' );
		}
		$node = self::target( $item['node_id'] );
		if ( is_wp_error( $node ) ) {
			return $node;
		}

		$data    = array();
		$content = false;
		foreach ( array( 'title', 'text', 'note' ) as $key ) {
			if ( ! isset( $fields[ $key ] ) ) {
				continue;
			}
			if ( null === $expected ) {
				return Db::bad( 'office_need_version', 'Не указана версия промта (updated_at). Обнови страницу.' );
			}
			if ( strcmp( (string) $item['updated_at'], $expected ) > 0 ) {
				return Db::conflict( 'office_conflict', 'Промт уже изменили с другого устройства. Скопируй свой текст и обнови страницу.', array( 'current' => self::shape( $item ) ) );
			}
			if ( $fields[ $key ] !== (string) $item[ $key ] ) {
				$data[ $key ] = $fields[ $key ];
				$content      = true;
			}
		}
		$asked = isset( $fields['title'] ) || isset( $fields['text'] ) || isset( $fields['note'] );
		foreach ( array( 'kind', 'chat_url' ) as $key ) {
			if ( isset( $fields[ $key ] ) ) {
				$data[ $key ] = $fields[ $key ];
			}
		}

		if ( isset( $fields['used'] ) || isset( $fields['improved'] ) ) {
			$used     = isset( $fields['used'] ) ? (bool) $fields['used'] : $item['is_used'];
			$improved = isset( $fields['improved'] ) ? (bool) $fields['improved'] : $item['is_improved'];
			if ( isset( $fields['used'] ) && ! $used ) {
				$improved = false;
			} elseif ( $improved ) {
				$used = true;
			}
			$now = Schema::now();
			if ( $used !== $item['is_used'] ) {
				$data['is_used'] = $used ? 1 : 0;
				$data['used_at'] = $used ? $now : null;
			}
			if ( $improved !== $item['is_improved'] ) {
				$data['is_improved'] = $improved ? 1 : 0;
				$data['improved_at'] = $improved ? $now : null;
			}
			$asked = true;
		}
		if ( ! $data ) {
			return $asked ? self::shape( $item ) : Db::bad( 'office_nothing', 'Нечего сохранять.' );
		}

		global $wpdb;
		if ( $content ) {
			$data['updated_at'] = Schema::now();
		}
		if ( false === $wpdb->update( Schema::table( 'prompt_items' ), $data, array( 'id' => $id ) ) ) {
			return Rest\Base::db_error();
		}
		Nodes::touch( $node['project_id'] );
		return self::get( $id ) ?? Rest\Base::db_error();
	}

	/**
	 * Удаление пункта.
	 *
	 * @param int $id Пункт.
	 * @return array{deleted:bool,id:int}|\WP_Error
	 */
	public static function delete( int $id ) {
		$item = self::row( $id );
		if ( ! $item ) {
			return Rest\Base::not_found( 'Промт не найден. Обнови страницу.' );
		}
		$node = self::target( $item['node_id'] );
		if ( is_wp_error( $node ) ) {
			return $node;
		}
		global $wpdb;
		if ( false === $wpdb->delete( Schema::table( 'prompt_items' ), array( 'id' => $id ), array( '%d' ) ) ) {
			return Rest\Base::db_error();
		}
		Nodes::touch( $node['project_id'] );
		return array(
			'deleted' => true,
			'id'      => $id,
		);
	}

	/**
	 * Порядок пунктов. Приходит полный список id доски в новом порядке; если состав на сервере другой — 409.
	 *
	 * @param int   $node_id Узел.
	 * @param int[] $ids     Все id доски в новом порядке.
	 * @return array{ids:list<int>}|\WP_Error
	 */
	public static function reorder( int $node_id, array $ids ) {
		$node = self::target( $node_id );
		if ( is_wp_error( $node ) ) {
			return $node;
		}
		$given = array_values( array_map( 'intval', $ids ) );

		global $wpdb;
		$table = Schema::table( 'prompt_items' );

		return Db::transaction(
			static function () use ( $wpdb, $table, $node, $given ) {
				$existing = array_map( 'intval', $wpdb->get_col( $wpdb->prepare( "SELECT id FROM $table WHERE node_id = %d FOR UPDATE", $node['id'] ) ) );
				$sorted   = $given;
				sort( $sorted );
				sort( $existing );
				if ( $sorted !== $existing || count( array_unique( $given ) ) !== count( $given ) ) {
					return Db::conflict( 'office_stale', 'Состав доски изменился. Обнови страницу.' );
				}
				foreach ( $given as $i => $id ) {
					Db::ok( $wpdb->update( $table, array( 'position' => $i + 1 ), array( 'id' => $id ), array( '%d' ), array( '%d' ) ) );
				}
				Nodes::touch( $node['project_id'] );
				return array( 'ids' => $given );
			}
		);
	}

	/**
	 * Следующее место в конце доски.
	 *
	 * @param int $node_id Узел.
	 */
	public static function tail( int $node_id ): int {
		global $wpdb;
		$table = Schema::table( 'prompt_items' );
		return 1 + (int) $wpdb->get_var( $wpdb->prepare( "SELECT COALESCE(MAX(position), 0) FROM $table WHERE node_id = %d", $node_id ) );
	}

	/**
	 * Сколько пунктов на доске узла.
	 *
	 * @param int $node_id Узел.
	 */
	public static function count( int $node_id ): int {
		global $wpdb;
		$table = Schema::table( 'prompt_items' );
		return (int) $wpdb->get_var( $wpdb->prepare( "SELECT COUNT(*) FROM $table WHERE node_id = %d", $node_id ) );
	}

	/**
	 * Текст промта или заметки: переводы строк приведены к \n, управляющие символы убраны, края обрезаны.
	 * Разметка не трогается: в промте бывают теги и код.
	 *
	 * @param mixed $value Значение от клиента.
	 */
	public static function clean_text( mixed $value ): string {
		if ( ! is_string( $value ) ) {
			return '';
		}
		$value = wp_check_invalid_utf8( $value );
		$value = str_replace( array( "\r\n", "\r" ), "\n", $value );
		$value = (string) preg_replace( '/[^\P{Cc}\n\t]+|[\x{2028}\x{2029}\x{202A}-\x{202E}\x{2066}-\x{2069}\x{FEFF}]+/u', '', $value );
		$value = (string) preg_replace( '/[ \t]+$/m', '', $value );
		return trim( $value, "\n" );
	}

	/**
	 * Ссылка на чат: пустая строка или адрес http(s) с узлом; иначе null.
	 *
	 * @param mixed $value Значение от клиента.
	 */
	public static function clean_url( mixed $value ): ?string {
		$value = Text::line( $value );
		if ( '' === $value ) {
			return '';
		}
		if ( strlen( $value ) > self::URL_MAX ) {
			return null;
		}
		$parts = wp_parse_url( $value );
		if ( ! is_array( $parts ) || ! in_array( strtolower( (string) ( $parts['scheme'] ?? '' ) ), array( 'http', 'https' ), true ) || empty( $parts['host'] ) ) {
			return null;
		}
		$url = esc_url_raw( $value, array( 'http', 'https' ) );
		return '' === $url ? null : $url;
	}

	/**
	 * Пункт в виде ответа API.
	 *
	 * @param int $id Пункт.
	 * @return array<string,mixed>|null
	 */
	private static function get( int $id ): ?array {
		$row = self::row( $id );
		return $row ? self::shape( $row ) : null;
	}

	/**
	 * Приводит типы строки.
	 *
	 * @param array<string,mixed> $row Строка из базы.
	 * @return array<string,mixed>
	 */
	private static function cast( array $row ): array {
		foreach ( array( 'id', 'node_id', 'position' ) as $key ) {
			$row[ $key ] = (int) $row[ $key ];
		}
		$row['is_used']     = (bool) (int) $row['is_used'];
		$row['is_improved'] = (bool) (int) $row['is_improved'];
		$row['kind']        = in_array( $row['kind'], self::KINDS, true ) ? $row['kind'] : 'private';
		return $row;
	}

	/**
	 * Пункт для ответа API.
	 *
	 * @param array<string,mixed> $row Строка после cast().
	 * @return array<string,mixed>
	 */
	private static function shape( array $row ): array {
		return array(
			'id'          => $row['id'],
			'node_id'     => $row['node_id'],
			'kind'        => $row['kind'],
			'title'       => (string) $row['title'],
			'text'        => (string) $row['text'],
			'used'        => $row['is_used'],
			'used_at'     => Db::iso( $row['used_at'] ),
			'improved'    => $row['is_improved'],
			'improved_at' => Db::iso( $row['improved_at'] ),
			'chat_url'    => (string) $row['chat_url'],
			'note'        => (string) $row['note'],
			'position'    => $row['position'],
			'updated_at'  => Db::iso( $row['updated_at'] ),
		);
	}
}
