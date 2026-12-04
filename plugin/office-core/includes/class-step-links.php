<?php
/**
 * Связь шагов этапов «Пути к цели» с делами календаря («своё дело» без проекта).
 *
 * @package Office\Core
 */

namespace Office\Core;

defined( 'ABSPATH' ) || exit;

/**
 * Связь хранится одним полем `plan_items.step_ref` = «<проект>.<этап>.<шаг>» (идентификаторы страницы «Путь к цели»); у шага второго
 * пути («goal-path-2») к ссылке добавлено «@2»: идентификаторы этапов и шагов уникальны только внутри страницы (решение № 859). У одного пользователя
 * на один шаг не больше одного дела (уникальный индекс user_step); несколько блоков календаря ставятся на это дело.
 * Название и отметка живут в шаге, дело их повторяет: шаг → дело (после записи значений страницы, `sync_steps`), дело → шаг
 * (после правки дела, `push_item`). Удаление шага удаляет связанные дела вместе с блоками; удаление дела шаг не трогает.
 * Адрес, проект и название этапа для календаря читаются живыми (`context`), в делах не хранятся. Решения № 836, 837.
 */
final class Step_Links {

	public const PAGE      = 'goal-path';
	public const TITLE_MAX = 200;

	/**
	 * Страницы, чьи шаги можно ставить в календарь: ключ => суффикс ссылки. У первой пути ссылка прежняя, без суффикса.
	 */
	public const PAGES = array(
		'goal-path'   => '',
		'goal-path-2' => '@2',
	);

	/**
	 * Ссылка «<проект>.<этап>.<шаг>» (у второго пути с «@2»).
	 *
	 * @param int    $project_id Проект.
	 * @param string $stage      Этап.
	 * @param string $step       Шаг.
	 * @param string $page       Ключ страницы.
	 */
	/**
	 * Подходит ли ключ страницы для «Пути к цели» (goal-path, goal-path-2 или динамический goal-path-<id>).
	 *
	 * @param string $page Ключ страницы.
	 */
	public static function is_page( string $page ): bool {
		return 1 === preg_match( '/^goal-path(?:-[a-z0-9]{1,30})?\z/D', $page );
	}

	public static function ref( int $project_id, string $stage, string $step, string $page = self::PAGE ): string {
		$suffix = str_starts_with( $page, 'goal-path-' ) ? '@' . substr( $page, 10 ) : '';
		return $project_id . '.' . $stage . '.' . $step . $suffix;
	}

	/**
	 * Разбор ссылки; null — ссылка не того вида.
	 *
	 * @param string $ref Ссылка.
	 * @return array{0:int,1:string,2:string,3:string}|null Проект, этап, шаг, ключ страницы.
	 */
	public static function parse( string $ref ): ?array {
		if ( 1 !== preg_match( '/^([1-9][0-9]{0,9})\.([a-z0-9]{4,16})\.([a-z0-9]{4,16})(?:@([a-z0-9-]{1,30}))?\z/D', $ref, $m ) ) {
			return null;
		}
		return array( (int) $m[1], $m[2], $m[3], empty( $m[4] ) ? self::PAGE : 'goal-path-' . $m[4] );
	}

	/**
	 * Шаг страницы: JSON значения как массив; null — шага нет.
	 *
	 * @param int    $page_id Строка страницы.
	 * @param string $stage   Этап.
	 * @param string $step    Шаг.
	 * @return array<string,mixed>|null
	 */
	private static function step_value( int $page_id, string $stage, string $step ): ?array {
		global $wpdb;
		$table = Schema::table( 'tool_values' );
		$raw   = $wpdb->get_var( $wpdb->prepare( "SELECT value FROM $table WHERE page_id = %d AND field_key = %s", $page_id, 'step.' . $stage . '.' . $step ) );
		$data  = is_string( $raw ) ? json_decode( $raw, true, 4 ) : null;
		return is_array( $data ) && isset( $data['t'] ) && is_string( $data['t'] ) ? $data : null;
	}

	/**
	 * Шаг для планирования: проект не в архиве, страница включена, шаг есть.
	 *
	 * @param string $ref Ссылка.
	 * @return array{inst:array<string,mixed>,step:array<string,mixed>}|\WP_Error
	 */
	private static function live( string $ref ) {
		$parts = self::parse( $ref );
		if ( null === $parts ) {
			return Db::bad( 'office_bad_step', 'Шаг указан неверно.' );
		}
		$project = Nodes::row( $parts[0] );
		if ( ! $project || 0 !== $project['depth'] ) {
			return Rest\Base::not_found( 'Проект не найден. Обнови страницу.' );
		}
		if ( Nodes::is_hidden( $project ) ) {
			return Db::conflict( 'office_archived', 'Проект в архиве. Сначала верни.' );
		}
		$inst = Tools::instance( $parts[0], $parts[3] );
		$step = $inst ? self::step_value( $inst['id'], $parts[1], $parts[2] ) : null;
		if ( ! $inst || null === $step ) {
			return Rest\Base::not_found( 'Шаг не найден. Обнови страницу.' );
		}
		return array(
			'inst' => $inst,
			'step' => $step,
		);
	}

	/**
	 * Дело пользователя для шага.
	 *
	 * @param int    $user_id Пользователь.
	 * @param string $ref     Ссылка.
	 * @return int 0, если дела нет.
	 */
	public static function find( int $user_id, string $ref ): int {
		global $wpdb;
		$items = Schema::table( 'plan_items' );
		return (int) $wpdb->get_var( $wpdb->prepare( "SELECT id FROM $items WHERE user_id = %d AND step_ref = %s AND node_id IS NULL", $user_id, $ref ) );
	}

	/**
	 * Дело пользователя для шага: найденное или новое (без сектора, название и отметка из шага).
	 * Выполненный шаг не планируется (409).
	 *
	 * @param int    $user_id Пользователь.
	 * @param string $ref     Ссылка.
	 * @return array{id:int,created:bool}|\WP_Error
	 */
	public static function item_for( int $user_id, string $ref ) {
		$live = self::live( $ref );
		if ( is_wp_error( $live ) ) {
			return $live;
		}
		if ( ! empty( $live['step']['d'] ) ) {
			return Db::conflict( 'office_step_done', 'Шаг уже выполнен: планировать нечего. Сними отметку, если он ещё в работе.' );
		}
		$found = self::find( $user_id, $ref );
		if ( $found ) {
			return array(
				'id'      => $found,
				'created' => false,
			);
		}
		global $wpdb;
		$items = Schema::table( 'plan_items' );
		$title = Text::line( $live['step']['t'] );
		return Db::transaction(
			static function () use ( $wpdb, $items, $user_id, $ref, $title ) {
				$have = count( (array) $wpdb->get_col( $wpdb->prepare( "SELECT id FROM $items WHERE user_id = %d FOR UPDATE", $user_id ) ) );
				$race = self::find( $user_id, $ref );
				if ( $race ) {
					return array(
						'id'      => $race,
						'created' => false,
					);
				}
				if ( $have >= Plan::MAX_ITEMS ) {
					return Db::conflict( 'office_too_many', sprintf( 'В плане не больше %d дел. Убери выполненные.', Plan::MAX_ITEMS ) );
				}
				$pos = 1 + (int) $wpdb->get_var( $wpdb->prepare( "SELECT COALESCE(MAX(position), 0) FROM $items WHERE user_id = %d", $user_id ) );
				Db::ok(
					$wpdb->insert(
						$items,
						array(
							'user_id'    => $user_id,
							'title'      => $title,
							'sector'     => '',
							'step_ref'   => $ref,
							'position'   => $pos,
							'created_at' => Schema::now(),
						)
					)
				);
				return array(
					'id'      => (int) $wpdb->insert_id,
					'created' => true,
				);
			}
		);
	}

	/**
	 * Ссылка дела пользователя на шаг; пустая строка — дело не связано.
	 *
	 * @param int $user_id Пользователь.
	 * @param int $id      Дело.
	 */
	public static function ref_of_item( int $user_id, int $id ): string {
		global $wpdb;
		$items = Schema::table( 'plan_items' );
		return (string) $wpdb->get_var( $wpdb->prepare( "SELECT step_ref FROM $items WHERE id = %d AND user_id = %d AND node_id IS NULL", $id, $user_id ) );
	}

	/**
	 * Шаг записан или удалён на странице: связанные дела (всех пользователей) повторяют название и отметку, дела удалённых шагов
	 * удаляются с блоками. Вызывается после записи значений, вне транзакции записи (закрытие блоков открывает свою).
	 *
	 * @param array{project_id:int,key?:string} $inst Страница проекта.
	 * @param array<string,?string> $changes Что записано: ключ => значение или null (удалено).
	 */
	public static function sync_steps( array $inst, array $changes ): void {
		$steps = array();
		foreach ( $changes as $key => $value ) {
			if ( 1 !== preg_match( '/^step\.([a-z0-9]{4,16})\.([a-z0-9]{4,16})\z/D', (string) $key, $m ) ) {
				continue;
			}
			$data = null === $value ? null : json_decode( (string) $value, true, 4 );
			if ( null !== $value && ! is_array( $data ) ) {
				continue;
			}
			$steps[ self::ref( (int) $inst['project_id'], $m[1], $m[2], (string) ( $inst['key'] ?? self::PAGE ) ) ] = $data;
		}
		if ( ! $steps ) {
			return;
		}
		global $wpdb;
		$items = Schema::table( 'plan_items' );
		$drop  = array();
		foreach ( array_chunk( array_keys( $steps ), 200 ) as $chunk ) {
			$marks = implode( ',', array_fill( 0, count( $chunk ), '%s' ) );
			$rows  = $wpdb->get_results( $wpdb->prepare( "SELECT id, step_ref, title, is_done FROM $items WHERE step_ref IN ($marks)", $chunk ), ARRAY_A ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- только плейсхолдеры.
			foreach ( $rows ? $rows : array() as $row ) {
				$data = $steps[ $row['step_ref'] ] ?? null;
				if ( null === $data ) {
					$drop[] = (int) $row['id'];
					continue;
				}
				$title = Text::line( (string) ( $data['t'] ?? '' ) );
				if ( '' !== $title && $title !== $row['title'] ) {
					$wpdb->update( $items, array( 'title' => $title ), array( 'id' => (int) $row['id'] ), array( '%s' ), array( '%d' ) );
				}
				$done = ! empty( $data['d'] );
				if ( $done !== (bool) (int) $row['is_done'] ) {
					$wpdb->update( $items, array( 'is_done' => $done ? 1 : 0 ), array( 'id' => (int) $row['id'] ), array( '%d' ), array( '%d' ) );
					if ( $done ) {
						Blocks::close_target( 'item', (int) $row['id'] );
					}
				}
			}
		}
		if ( $drop ) {
			Plan::remove( $drop );
		}
	}

	/**
	 * Дело правится в календаре или плане: название и отметка передаются шагу. Названия связанного дела и шага совпадают, поэтому у
	 * шага с форматированным описанием новое название заменяет весь текст (описание сбрасывается). Если шага больше нет, связь
	 * снимается; архивный проект и выключенная страница шаг не меняют (дело правится только у себя).
	 *
	 * @param int       $user_id Пользователь.
	 * @param int       $id      Дело.
	 * @param string|null $title Новое название или null.
	 * @param bool|null $done    Новая отметка или null.
	 * @return \WP_Error|null
	 */
	public static function push_item( int $user_id, int $id, ?string $title, ?bool $done ): ?\WP_Error {
		$ref = self::ref_of_item( $user_id, $id );
		if ( '' === $ref ) {
			return null;
		}
		$parts   = self::parse( $ref );
		$project = null === $parts ? null : Nodes::row( $parts[0] );
		if ( null === $parts || ! $project || 0 !== $project['depth'] ) {
			self::detach( $id );
			return null;
		}
		$inst = Tools::instance( $parts[0], $parts[3] );
		if ( Nodes::is_hidden( $project ) || ! $inst ) {
			return null;
		}
		$step = self::step_value( $inst['id'], $parts[1], $parts[2] );
		if ( null === $step ) {
			self::detach( $id );
			return null;
		}
		$next = $step;
		if ( null !== $title && $title !== $step['t'] ) {
			$next['t'] = $title;
			unset( $next['h'] );
		}
		if ( null !== $done ) {
			$next['d'] = $done ? 1 : 0;
		}
		if ( $next == $step ) { // phpcs:ignore Universal.Operators.StrictComparisons.LooseEqual -- сравнение массивов без порядка ключей.
			return null;
		}
		$written = Tools::write( $inst, array( 'step.' . $parts[1] . '.' . $parts[2] => wp_json_encode( $next, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES ) ), $user_id );
		return is_wp_error( $written ) ? $written : null;
	}

	/**
	 * Снимает связь дела с шагом.
	 *
	 * @param int $id Дело.
	 */
	private static function detach( int $id ): void {
		global $wpdb;
		$wpdb->update( Schema::table( 'plan_items' ), array( 'step_ref' => null ), array( 'id' => $id ), null, array( '%d' ) );
	}

	/**
	 * Проект удаляется: связанные с его шагами дела уходят с блоками. Внутри транзакции удаления проекта.
	 *
	 * @param int $project_id Проект.
	 * @throws Db_Failure Если запрос не выполнился.
	 */
	public static function delete_for_project( int $project_id ): void {
		global $wpdb;
		$items = Schema::table( 'plan_items' );
		$ids   = array_map( 'intval', (array) $wpdb->get_col( $wpdb->prepare( "SELECT id FROM $items WHERE step_ref LIKE %s", $wpdb->esc_like( $project_id . '.' ) . '%' ) ) );
		if ( ! $ids ) {
			return;
		}
		$list = Db::ids( $ids );
		Blocks::delete_for( 'item_id', $ids );
		Db::ok( $wpdb->query( 'DELETE FROM ' . Schema::table( 'plan_steps' ) . " WHERE item_id IN ($list)" ) );
		Db::ok( $wpdb->query( "DELETE FROM $items WHERE id IN ($list)" ) );
	}

	/**
	 * Страница «Путь к цели» очищается: связанные с шагами этой страницы дела уходят с блоками. Внутри транзакции.
	 *
	 * @param int    $project_id Проект.
	 * @param string $page       Ключ страницы (goal-path или goal-path-2).
	 * @throws Db_Failure Если запрос не выполнился.
	 */
	public static function delete_for_page( int $project_id, string $page ): void {
		global $wpdb;
		$items = Schema::table( 'plan_items' );
		$rows  = $wpdb->get_results( $wpdb->prepare( "SELECT id, step_ref FROM $items WHERE step_ref LIKE %s", $wpdb->esc_like( $project_id . '.' ) . '%' ), ARRAY_A );
		$ids   = array();
		foreach ( $rows as $row ) {
			$parsed = self::parse( (string) $row['step_ref'] );
			if ( $parsed && $parsed[0] === $project_id && $parsed[3] === $page ) {
				$ids[] = (int) $row['id'];
			}
		}
		if ( ! $ids ) {
			return;
		}
		$list = Db::ids( $ids );
		Blocks::delete_for( 'item_id', $ids );
		Db::ok( $wpdb->query( 'DELETE FROM ' . Schema::table( 'plan_steps' ) . " WHERE item_id IN ($list)" ) );
		Db::ok( $wpdb->query( "DELETE FROM $items WHERE id IN ($list)" ) );
	}

	/**
	 * Для календаря: адрес страницы, проект и название этапа по ссылкам. Нет в ответе — связь не показывается (страница выключена,
	 * шаг или этап исчезли); у архивного проекта — только hidden.
	 *
	 * @param list<string> $refs Ссылки.
	 * @return array<string,array<string,mixed>> Ссылка => url, project, stage или hidden.
	 */
	public static function context( array $refs ): array {
		global $wpdb;
		$by = array();
		foreach ( array_unique( $refs ) as $ref ) {
			$parts = self::parse( (string) $ref );
			if ( $parts ) {
				$by[ $parts[0] ][ (string) $ref ] = $parts;
			}
		}
		if ( ! $by ) {
			return array();
		}
		$nodes = Schema::table( 'nodes' );
		$pages = Schema::table( 'tool_pages' );
		$vals  = Schema::table( 'tool_values' );
		$ids   = Db::ids( array_keys( $by ) );
		$title = array();
		$gone  = array();
		foreach ( (array) $wpdb->get_results( "SELECT id, title, is_archived FROM $nodes WHERE depth = 0 AND id IN ($ids)", ARRAY_A ) as $row ) {
			$title[ (int) $row['id'] ] = (string) $row['title'];
			$gone[ (int) $row['id'] ]  = (bool) (int) $row['is_archived'];
		}
		$page = array();
		$keys = array_keys( self::PAGES );
		$mark = implode( ',', array_fill( 0, count( $keys ), '%s' ) );
		foreach ( (array) $wpdb->get_results( $wpdb->prepare( "SELECT project_id, page_key, id FROM $pages WHERE page_key IN ($mark) AND enabled = 1 AND project_id IN ($ids)", $keys ), ARRAY_A ) as $row ) { // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- только плейсхолдеры.
			$page[ (int) $row['project_id'] ][ (string) $row['page_key'] ] = (int) $row['id'];
		}
		$out = array();
		foreach ( $by as $project_id => $list ) {
			if ( ! empty( $gone[ $project_id ] ) ) {
				foreach ( array_keys( $list ) as $ref ) {
					$out[ $ref ] = array( 'hidden' => true );
				}
				continue;
			}
			if ( ! isset( $title[ $project_id ] ) ) {
				continue;
			}
			$by_page = array();
			foreach ( $list as $ref => $parts ) {
				$by_page[ $parts[3] ][ $ref ] = $parts;
			}
			$base = Projects::url( $project_id );
			foreach ( $by_page as $page_key => $sub ) {
				if ( ! isset( $page[ $project_id ][ $page_key ] ) ) {
					continue;
				}
				$keys = array();
				foreach ( $sub as $parts ) {
					$keys[ 'stage.' . $parts[1] ]                   = true;
					$keys[ 'step.' . $parts[1] . '.' . $parts[2] ] = true;
				}
				$marks  = implode( ',', array_fill( 0, count( $keys ), '%s' ) );
				$stored = array();
				foreach ( (array) $wpdb->get_results( $wpdb->prepare( "SELECT field_key, value FROM $vals WHERE page_id = %d AND field_key IN ($marks)", array_merge( array( $page[ $project_id ][ $page_key ] ), array_keys( $keys ) ) ), ARRAY_A ) as $row ) { // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- только плейсхолдеры.
					$stored[ (string) $row['field_key'] ] = (string) $row['value'];
				}
				foreach ( $sub as $ref => $parts ) {
					$stage = json_decode( $stored[ 'stage.' . $parts[1] ] ?? '', true, 4 );
					if ( ! isset( $stored[ 'step.' . $parts[1] . '.' . $parts[2] ] ) || ! is_array( $stage ) ) {
						continue;
					}
					$out[ $ref ] = array(
						'url'     => $base . 'tool/' . $page_key . '/',
						'project' => array(
							'id'    => $project_id,
							'title' => $title[ $project_id ],
							'url'   => $base,
						),
						'stage'   => (string) ( $stage['t'] ?? '' ),
					);
				}
			}
		}
		return $out;
	}

	/**
	 * Шаги страницы, поставленные в календарь пользователем: «<этап>.<шаг>» => дело, число блоков и ближайший день.
	 *
	 * @param int    $user_id    Пользователь.
	 * @param int    $project_id Проект.
	 * @param string $page       Ключ страницы.
	 * @return array<string,array{item_id:int,blocks:int,next:?string}>
	 */
	public static function planned( int $user_id, int $project_id, string $page = self::PAGE ): array {
		global $wpdb;
		$items  = Schema::table( 'plan_items' );
		$blocks = Schema::table( 'blocks' );
		$rows   = $wpdb->get_results(
			$wpdb->prepare(
				"SELECT i.id, i.step_ref, COUNT(b.id) AS n, MIN(CASE WHEN COALESCE(b.day_end, b.day) >= %s OR b.repeat_kind IS NOT NULL THEN b.day END) AS next
				FROM $items i LEFT JOIN $blocks b ON b.item_id = i.id AND b.user_id = i.user_id
				WHERE i.user_id = %d AND i.node_id IS NULL AND i.is_done = 0 AND i.step_ref LIKE %s GROUP BY i.id, i.step_ref",
				Calendar::today(),
				$user_id,
				$wpdb->esc_like( $project_id . '.' ) . '%'
			),
			ARRAY_A
		);
		$out = array();
		foreach ( $rows ? $rows : array() as $row ) {
			$parts = self::parse( (string) $row['step_ref'] );
			if ( $parts && $parts[3] === $page && (int) $row['n'] > 0 ) {
				$out[ $parts[1] . '.' . $parts[2] ] = array(
					'item_id' => (int) $row['id'],
					'blocks'  => (int) $row['n'],
					'next'    => empty( $row['next'] ) ? null : (string) $row['next'],
				);
			}
		}
		return $out;
	}
}
