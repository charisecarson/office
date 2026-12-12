<?php
/**
 * Стена карточек: сводная проекта и справочник (ТЗ, 3.3, экраны 8 и 9).
 *
 * @package Office\Core
 */

namespace Office\Core;

defined( 'ABSPATH' ) || exit;

// phpcs:disable WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- свои таблицы, имена из Schema::table().

/**
 * Карточки — строки `notes` со scope `wall` (проект) или `reference` (общий справочник).
 * Правка, удаление и версии идут общим кодом заметок (Notes); здесь состав стены, создание и порядок.
 */
final class Wall {

	public const MAX_CARDS = 500;

	/**
	 * Стена целиком: карточки по порядку, число карточек по типам.
	 *
	 * @param int|null $project_id Проект; null — справочник.
	 * @return array<string,mixed> project_id, total, types, cards; у справочника ещё favorites, sections (с числом карточек) и unsectioned.
	 */
	public static function get( ?int $project_id ): array {
		$cards = self::cards( $project_id );
		$types = array_fill_keys( Card_Tags::slugs(), 0 );
		foreach ( $cards as $card ) {
			if ( isset( $types[ (string) $card['card_type'] ] ) ) {
				++$types[ $card['card_type'] ];
			}
		}
		$out  = array(
			'project_id' => $project_id,
			'total'      => count( $cards ),
			'types'      => $types,
			'favorites'  => count( array_filter( $cards, static fn( $c ) => ! empty( $c['favorite'] ) ) ),
			'cards'      => $cards,
		);
		$out += Sections::with_counts( $project_id );
		return $out;
	}

	/**
	 * Карточки в порядке стены.
	 *
	 * @param int|null $project_id Проект; null — справочник.
	 * @return list<array<string,mixed>>
	 */
	public static function cards( ?int $project_id ): array {
		global $wpdb;
		$table = Schema::table( 'notes' );
		$cols  = Notes::COLS;
		$rows  = null === $project_id
			? $wpdb->get_results( "SELECT $cols FROM $table WHERE scope = 'reference' ORDER BY position, id", ARRAY_A )
			: $wpdb->get_results( $wpdb->prepare( "SELECT $cols FROM $table WHERE scope = 'wall' AND project_id = %d ORDER BY position, id", $project_id ), ARRAY_A );
		return array_map( static fn( $r ) => Notes::shape( Notes::cast( $r ) ), $rows ? $rows : array() );
	}

	/**
	 * Все карточки сводной проекта для экспорта: строки с Markdown.
	 *
	 * @param int $project_id Проект.
	 * @return list<array<string,mixed>>
	 */
	public static function rows( int $project_id ): array {
		global $wpdb;
		$table = Schema::table( 'notes' );
		$cols  = Notes::COLS;
		$rows  = $wpdb->get_results(
			$wpdb->prepare( "SELECT $cols FROM $table WHERE scope = 'wall' AND project_id = %d ORDER BY position, id", $project_id ),
			ARRAY_A
		);
		return array_map( array( Notes::class, 'cast' ), $rows ? $rows : array() );
	}

	/**
	 * Проект, на стене которого можно менять карточки: корень, не в архиве.
	 *
	 * @param int $project_id Проект.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function target( int $project_id ) {
		$node = Nodes::row( $project_id );
		if ( ! $node ) {
			return Rest\Base::not_found( 'Проект не найден. Обнови страницу.' );
		}
		if ( 0 !== $node['depth'] ) {
			return Db::bad( 'office_bad_target', 'Информация есть только у проекта.' );
		}
		if ( Nodes::is_hidden( $node ) ) {
			return Db::conflict( 'office_archived', 'Проект в архиве. Сначала верни.' );
		}
		return $node;
	}

	/**
	 * Новая карточка в конце стены.
	 *
	 * @param string   $scope      wall или reference.
	 * @param int|null $project_id Проект для сводной.
	 * @param string   $title      Заголовок (обязателен, нормализован).
	 * @param string   $type       Тип карточки.
	 * @param string   $html       HTML от клиента.
	 * @param string   $md         Markdown от клиента.
	 * @param int      $user_id    Автор.
	 * @param int      $section    Раздел справочника или проекта; 0 — без раздела.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function create( string $scope, ?int $project_id, string $title, string $type, string $html, string $md, int $user_id, int $section = 0 ) {
		if ( ! in_array( $type, Card_Tags::slugs(), true ) ) {
			return Db::bad( 'office_bad_type', 'Такого тега нет.' );
		}
		$node = array(
			'id'         => 0,
			'project_id' => 0,
		);
		if ( 'wall' === $scope ) {
			$node = self::target( (int) $project_id );
			if ( is_wp_error( $node ) ) {
				return $node;
			}
		}
		$sec_project = 'wall' === $scope ? (int) $node['project_id'] : null;
		if ( ! Sections::exists( $section, $sec_project ) ) {
			return Db::conflict( 'office_stale', 'Такого раздела нет. Обнови страницу.' );
		}
		$html = Sanitizer::clean( $html );
		if ( Sanitizer::too_big( $html ) ) {
			return Db::bad( 'office_too_long', Notes::TOO_LONG );
		}

		return Db::transaction(
			static function () use ( $scope, $node, $title, $type, $html, $md, $user_id, $section ) {
				$total = self::count( $scope, $node['project_id'] );
				if ( $total >= self::MAX_CARDS ) {
					return Db::conflict( 'office_too_many', sprintf( 'На стене не больше %d карточек.', self::MAX_CARDS ) );
				}
				$id = Notes::insert(
					$node,
					$title,
					$html,
					$md,
					$user_id,
					false,
					array(
						'scope'    => $scope,
						'type'     => $type,
						'position' => self::tail( $scope, $node['project_id'] ),
						'section'  => $section,
					)
				);
				Nodes::touch( $node['project_id'] );
				return Notes::get( $id );
			}
		);
	}

	/**
	 * Переносит карточку справочника или информации проекта в раздел (0 — без раздела). Время правки карточки не меняется:
	 * перенос не правит текст, а открытое окно правки не должно из-за него получить конфликт версий.
	 *
	 * @param int      $id         Карточка.
	 * @param int      $section    Раздел.
	 * @param int|null $project_id Проект для сводной или null для справочника.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function move( int $id, int $section, ?int $project_id = null ) {
		if ( null !== $project_id ) {
			$node = self::target( $project_id );
			if ( is_wp_error( $node ) ) {
				return $node;
			}
		}
		global $wpdb;
		$table = Schema::table( 'notes' );
		$found = null === $project_id
			? (int) $wpdb->get_var( $wpdb->prepare( "SELECT id FROM $table WHERE id = %d AND scope = 'reference'", $id ) )
			: (int) $wpdb->get_var( $wpdb->prepare( "SELECT id FROM $table WHERE id = %d AND scope = 'wall' AND project_id = %d", $id, $project_id ) );
		if ( ! $found ) {
			return Rest\Base::not_found( 'Карточка не найдена. Обнови страницу.' );
		}
		if ( ! Sections::exists( $section, $project_id ) ) {
			return Db::conflict( 'office_stale', 'Такого раздела нет. Обнови страницу.' );
		}
		if ( false === $wpdb->update( $table, array( 'section_id' => $section ), array( 'id' => $id ), array( '%d' ), array( '%d' ) ) ) {
			return Rest\Base::db_error();
		}
		if ( null !== $project_id ) {
			Nodes::touch( $project_id );
		}
		return Notes::get( $id );
	}

	/**
	 * Отметка «избранное» у карточки справочника или информации проекта. Время правки не меняется (как при переносе в раздел).
	 *
	 * @param int      $id         Карточка.
	 * @param bool     $favorite   Отметка.
	 * @param int|null $project_id Проект для сводной или null для справочника.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function favorite( int $id, bool $favorite, ?int $project_id = null ) {
		return self::set_flag( $id, 'is_favorite', $favorite, $project_id );
	}

	/**
	 * Отметка «закреплено» у карточки справочника или информации проекта. Время правки не меняется.
	 *
	 * @param int      $id         Карточка.
	 * @param bool     $pinned     Отметка.
	 * @param int|null $project_id Проект для сводной или null для справочника.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function pin( int $id, bool $pinned, ?int $project_id = null ) {
		return self::set_flag( $id, 'is_pinned', $pinned, $project_id );
	}

	/**
	 * Меняет булев флаг карточки (`is_favorite` или `is_pinned`) без обновления `updated_at`.
	 *
	 * @param int      $id         Карточка.
	 * @param string   $column     Имя колонки (`is_favorite` или `is_pinned`).
	 * @param bool     $value      Значение.
	 * @param int|null $project_id Проект для сводной или null для справочника.
	 * @return array<string,mixed>|\WP_Error
	 */
	private static function set_flag( int $id, string $column, bool $value, ?int $project_id = null ) {
		if ( null !== $project_id ) {
			$node = self::target( $project_id );
			if ( is_wp_error( $node ) ) {
				return $node;
			}
		}
		global $wpdb;
		$table = Schema::table( 'notes' );
		$found = null === $project_id
			? (int) $wpdb->get_var( $wpdb->prepare( "SELECT id FROM $table WHERE id = %d AND scope = 'reference'", $id ) )
			: (int) $wpdb->get_var( $wpdb->prepare( "SELECT id FROM $table WHERE id = %d AND scope = 'wall' AND project_id = %d", $id, $project_id ) );
		if ( ! $found ) {
			return Rest\Base::not_found( 'Карточка не найдена. Обнови страницу.' );
		}
		if ( false === $wpdb->update( $table, array( $column => $value ? 1 : 0 ), array( 'id' => $id ), array( '%d' ), array( '%d' ) ) ) {
			return Rest\Base::db_error();
		}
		if ( null !== $project_id ) {
			Nodes::touch( $project_id );
		}
		return Notes::get( $id );
	}

	/**
	 * Следующее место в конце стены.
	 *
	 * @param string $scope      wall или reference.
	 * @param int    $project_id Проект или 0.
	 */
	public static function tail( string $scope, int $project_id ): int {
		global $wpdb;
		$table = Schema::table( 'notes' );
		$where = self::where( $scope, $project_id );
		return 1 + (int) $wpdb->get_var( "SELECT COALESCE(MAX(position), 0) FROM $table WHERE $where" );
	}

	/**
	 * Число карточек на стене.
	 *
	 * @param string $scope      wall или reference.
	 * @param int    $project_id Проект или 0.
	 */
	public static function count( string $scope, int $project_id ): int {
		global $wpdb;
		$table = Schema::table( 'notes' );
		$where = self::where( $scope, $project_id );
		return (int) $wpdb->get_var( "SELECT COUNT(*) FROM $table WHERE $where" );
	}

	/**
	 * Условие «карточки этой стены»: сводная проекта или справочник (у него нет проекта).
	 *
	 * @param string $scope      wall или reference.
	 * @param int    $project_id Проект или 0.
	 */
	private static function where( string $scope, int $project_id ): string {
		global $wpdb;
		return $project_id
			? $wpdb->prepare( 'scope = %s AND project_id = %d', $scope, $project_id )
			: $wpdb->prepare( 'scope = %s AND project_id IS NULL', $scope );
	}

	/**
	 * Порядок карточек. Приходит полный список id в новом порядке; если состав на сервере другой — 409.
	 *
	 * @param string   $scope      wall или reference.
	 * @param int|null $project_id Проект для сводной.
	 * @param int[]    $ids        Все id стены в новом порядке.
	 * @return array{ids:list<int>}|\WP_Error
	 */
	public static function reorder( string $scope, ?int $project_id, array $ids ) {
		$project = 0;
		if ( 'wall' === $scope ) {
			$node = self::target( (int) $project_id );
			if ( is_wp_error( $node ) ) {
				return $node;
			}
			$project = $node['project_id'];
		}
		$given = array_map( 'intval', $ids );

		global $wpdb;
		$table = Schema::table( 'notes' );

		return Db::transaction(
			static function () use ( $wpdb, $table, $scope, $project, $given ) {
				$where    = self::where( $scope, $project );
				$existing = array_map( 'intval', $wpdb->get_col( "SELECT id FROM $table WHERE $where FOR UPDATE" ) );
				$sorted   = $given;
				sort( $sorted );
				sort( $existing );
				if ( $sorted !== $existing || count( array_unique( $given ) ) !== count( $given ) ) {
					return Db::conflict( 'office_stale', 'Состав карточек изменился. Обнови страницу.' );
				}
				foreach ( $given as $i => $id ) {
					Db::ok( $wpdb->update( $table, array( 'position' => $i + 1 ), array( 'id' => $id ), array( '%d' ), array( '%d' ) ) );
				}
				Nodes::touch( $project );
				return array( 'ids' => $given );
			}
		);
	}
}
