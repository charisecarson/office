<?php
/**
 * Узлы дерева: проект, направление, задача, подзадача.
 *
 * @package Office\Core
 */

namespace Office\Core;

defined( 'ABSPATH' ) || exit;

// phpcs:disable WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared, WordPress.DB.PreparedSQL.NotPrepared -- свои таблицы, имена из Schema::table(), списки id приведены к int.

/**
 * Создание, правка, перенос, архив и удаление узлов. Тип узла — глубина (ТЗ, 3.1).
 */
final class Nodes {

	public const TITLE_MAX     = 255;
	public const FLAGS         = array( 'important', 'urgent' );
	public const PREVIEW_CHARS = 300;
	public const MAX_DEPTH     = 32;

	public const PURGE_WORD = 'удалить';

	public const ESTIMATE_MIN = 5;
	public const ESTIMATE_MAX = 60000;

	private const COLS = 'id, project_id, parent_id, depth, title, status, flag, color, group_id, category_id, type_id, due_on, estimate_min, calendar_off, show_materials, show_payments, show_fact, show_links, show_checklist, show_talk, show_files, position, board_position, client_hidden, dir_col, is_pinned, is_archived, archived_at, created_at, updated_at';

	/**
	 * Строка узла из базы.
	 *
	 * @param int $id Узел.
	 * @return array<string,mixed>|null
	 */
	public static function row( int $id ): ?array {
		global $wpdb;
		$nodes = Schema::table( 'nodes' );
		$cols  = self::COLS;
		$row   = $wpdb->get_row( $wpdb->prepare( "SELECT $cols FROM $nodes WHERE id = %d", $id ), ARRAY_A );
		return $row ? self::cast( $row ) : null;
	}

	/**
	 * Следующее место в конце колонки канбана: задачи проекта (глубина 2) с этим статусом.
	 *
	 * @param int    $project_id Проект.
	 * @param string $status     Статус колонки.
	 */
	public static function board_tail( int $project_id, string $status ): int {
		global $wpdb;
		$nodes = Schema::table( 'nodes' );
		return 1 + (int) $wpdb->get_var(
			$wpdb->prepare( "SELECT COALESCE(MAX(board_position), 0) FROM $nodes WHERE project_id = %d AND depth = 2 AND status = %s", $project_id, $status )
		);
	}

	/**
	 * Место в списке соседей при смене статуса: «Готово» — в конец, «В работе» — в начало, остальные статусы порядок не меняют.
	 * Закреплённые всё равно показываются выше (№ 360), поэтому «начало» и «конец» считаются внутри своей части списка.
	 *
	 * @param array<string,mixed> $node Узел до правки (строка из row()).
	 * @param string              $to   Новый статус.
	 * @return int|null Новая position или null, если порядок не меняется.
	 */
	public static function status_position( array $node, string $to ): ?int {
		if ( $node['depth'] < 2 || ( $node['status'] ?? 'none' ) === $to || ! in_array( $to, array( 'done', 'in_progress' ), true ) ) {
			return null;
		}
		global $wpdb;
		$nodes = Schema::table( 'nodes' );
		$agg   = 'done' === $to ? 'MAX' : 'MIN';
		$edge  = (int) $wpdb->get_var( $wpdb->prepare( "SELECT COALESCE($agg(position), 0) FROM $nodes WHERE parent_id = %d AND id <> %d", $node['parent_id'], $node['id'] ) );
		return 'done' === $to ? $edge + 1 : $edge - 1;
	}

	/**
	 * Закрепление: закреплённые соседи идут первыми. Узел встаёт в конец закреплённых и при закреплении,
	 * и при откреплении (тогда он первый среди незакреплённых), остальной порядок не меняется.
	 *
	 * @param array<string,mixed> $node   Узел до правки.
	 * @param bool                $pinned Новое значение.
	 */
	private static function set_pinned( array $node, bool $pinned ): void {
		global $wpdb;
		$nodes = Schema::table( 'nodes' );
		$rows  = $wpdb->get_results( $wpdb->prepare( "SELECT id, position, is_pinned FROM $nodes WHERE parent_id = %d AND id <> %d ORDER BY position, id", $node['parent_id'], $node['id'] ), ARRAY_A );
		$front = array();
		$back  = array();
		foreach ( $rows ? $rows : array() as $r ) {
			if ( (int) $r['is_pinned'] ) {
				$front[] = (int) $r['id'];
			} else {
				$back[] = (int) $r['id'];
			}
		}
		$order     = array_merge( $front, array( $node['id'] ), $back );
		$positions = array_column( $rows ? $rows : array(), 'position', 'id' );
		foreach ( $order as $i => $sid ) {
			$was = $sid === $node['id'] ? $node['position'] : (int) ( $positions[ $sid ] ?? 0 );
			if ( $was !== $i + 1 ) {
				self::ok( $wpdb->update( $nodes, array( 'position' => $i + 1 ), array( 'id' => $sid ), array( '%d' ), array( '%d' ) ) );
			}
		}
		self::ok( $wpdb->update( $nodes, array( 'is_pinned' => $pinned ? 1 : 0 ), array( 'id' => $node['id'] ), array( '%d' ), array( '%d' ) ) );
	}

	/**
	 * Узел в виде ответа API.
	 *
	 * @param int $id Узел.
	 * @return array<string,mixed>|null
	 */
	public static function get( int $id ): ?array {
		$row = self::row( $id );
		return $row ? self::shape( $row, office_can_manage() ? self::is_client_closed( $row ) : null ) : null;
	}

	/**
	 * Все узлы проекта, включая архивные, по id.
	 *
	 * @param int $project_id Проект.
	 * @return array<int,array<string,mixed>>
	 */
	public static function project_rows( int $project_id ): array {
		global $wpdb;
		$nodes = Schema::table( 'nodes' );
		$cols  = self::COLS;
		$rows  = $wpdb->get_results(
			$wpdb->prepare( "SELECT $cols FROM $nodes WHERE project_id = %d ORDER BY depth, position, id", $project_id ),
			ARRAY_A
		);
		$out   = array();
		foreach ( $rows ? $rows : array() as $row ) {
			$row               = self::cast( $row );
			$out[ $row['id'] ] = $row;
		}
		return $out;
	}

	/**
	 * Предки узла от корня проекта до родителя.
	 *
	 * @param int                                 $id  Узел.
	 * @param array<int,array<string,mixed>>|null $map Узлы проекта, если уже загружены.
	 * @return list<array<string,mixed>>
	 */
	public static function ancestors( int $id, ?array $map = null ): array {
		$row = $map[ $id ] ?? self::row( $id );
		if ( ! $row ) {
			return array();
		}
		$map  = $map ?? self::project_rows( $row['project_id'] );
		$out  = array();
		$seen = array();
		$cur  = $row['parent_id'];
		while ( $cur && isset( $map[ $cur ] ) && ! isset( $seen[ $cur ] ) ) {
			$seen[ $cur ] = true;
			array_unshift( $out, $map[ $cur ] );
			$cur = $map[ $cur ]['parent_id'];
		}
		return $out;
	}

	/**
	 * Ближайший архивный предок или null.
	 *
	 * @param int                                 $id  Узел.
	 * @param array<int,array<string,mixed>>|null $map Узлы проекта.
	 * @return array<string,mixed>|null
	 */
	public static function archived_ancestor( int $id, ?array $map = null ): ?array {
		foreach ( array_reverse( self::ancestors( $id, $map ) ) as $node ) {
			if ( $node['is_archived'] ) {
				return $node;
			}
		}
		return null;
	}

	/**
	 * Скрыт ли узел: сам в архиве или внутри архивного.
	 *
	 * @param array<string,mixed>                 $row Узел.
	 * @param array<int,array<string,mixed>>|null $map Узлы проекта.
	 */
	public static function is_hidden( array $row, ?array $map = null ): bool {
		return $row['is_archived'] || null !== self::archived_ancestor( $row['id'], $map );
	}

	/**
	 * Закрыт ли узел от клиентов: скрыт сам или лежит внутри скрытого направления или задачи (DECISIONS № 284).
	 * Архив здесь не учитывается: его проверяет is_hidden().
	 *
	 * @param array<string,mixed>                 $row Узел.
	 * @param array<int,array<string,mixed>>|null $map Узлы проекта.
	 */
	public static function is_client_closed( array $row, ?array $map = null ): bool {
		if ( $row['client_hidden'] ) {
			return true;
		}
		foreach ( self::ancestors( $row['id'], $map ) as $ancestor ) {
			if ( $ancestor['client_hidden'] ) {
				return true;
			}
		}
		return false;
	}

	/**
	 * Узлы, закрытые от клиентов в указанных проектах: скрытые и всё внутри них.
	 *
	 * @param int[] $project_ids Проекты.
	 * @return array<int,true>
	 */
	public static function client_closed_ids( array $project_ids ): array {
		global $wpdb;
		$project_ids = array_values( array_filter( array_map( 'intval', $project_ids ) ) );
		if ( ! $project_ids ) {
			return array();
		}
		$nodes    = Schema::table( 'nodes' );
		$in       = self::ids_sql( $project_ids );
		$projects = $wpdb->get_col( "SELECT DISTINCT project_id FROM $nodes WHERE client_hidden = 1 AND project_id IN ($in)" ); // phpcs:ignore WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- список id приведён к int.
		$closed   = array();
		foreach ( array_map( 'intval', $projects ? $projects : array() ) as $pid ) {
			$map = self::project_rows( $pid );
			foreach ( $map as $row ) {
				if ( ! isset( $closed[ $row['id'] ] ) && self::is_client_closed( $row, $map ) ) {
					$closed[ $row['id'] ] = true;
				}
			}
		}
		return $closed;
	}

	/**
	 * Сколько узлов скрыто от клиентов флагом в каждом проекте (без архивных; вложенное в скрытое не считается).
	 *
	 * @param int[] $project_ids Проекты.
	 * @return array<int,int> project_id => число (нули не возвращаются).
	 */
	public static function client_hidden_counts( array $project_ids ): array {
		global $wpdb;
		$project_ids = array_values( array_filter( array_map( 'intval', $project_ids ) ) );
		if ( ! $project_ids ) {
			return array();
		}
		$nodes = Schema::table( 'nodes' );
		$in    = self::ids_sql( $project_ids );
		$rows  = $wpdb->get_results( "SELECT project_id, COUNT(*) AS n FROM $nodes WHERE client_hidden = 1 AND is_archived = 0 AND project_id IN ($in) GROUP BY project_id", ARRAY_A ); // phpcs:ignore WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- список id приведён к int.
		$out   = array();
		foreach ( $rows ? $rows : array() as $row ) {
			$out[ (int) $row['project_id'] ] = (int) $row['n'];
		}
		return $out;
	}

	/**
	 * Новый узел в конце списка соседей. Задача и подзадача — «Без статуса».
	 *
	 * @param int    $parent_id Родитель.
	 * @param string $title     Проверенное название.
	 * @param int    $user_id   Автор.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function create( int $parent_id, string $title, int $user_id ) {
		$parent = self::row( $parent_id );
		if ( ! $parent ) {
			return Rest\Base::not_found( 'Родитель не найден. Обнови страницу.' );
		}
		if ( self::is_hidden( $parent ) ) {
			return self::conflict( 'office_archived', 'Место в архиве. Сначала верни его.' );
		}
		$depth = $parent['depth'] + 1;
		if ( $depth > self::MAX_DEPTH ) {
			return self::bad( 'office_too_deep', 'Слишком глубокая вложенность.' );
		}

		return self::transaction(
			static function () use ( $parent, $title, $user_id ) {
				return self::get( self::insert_child( $parent, $title, $user_id ) );
			}
		);
	}

	/**
	 * Вставка узла в конец соседей без своей транзакции: вызывается внутри чужой (мастер приоритетов, шаг 10.6).
	 * Родитель уже проверен: существует, не в архиве, глубина допустима.
	 *
	 * @param array<string,mixed> $parent  Родитель (self::row()).
	 * @param string              $title   Проверенное название.
	 * @param int                 $user_id Автор.
	 * @return int Новый id.
	 * @throws Db_Failure Если запрос не выполнился.
	 */
	public static function insert_child( array $parent, string $title, int $user_id ): int {
		global $wpdb;
		$nodes    = Schema::table( 'nodes' );
		$now      = Schema::now();
		$depth    = $parent['depth'] + 1;
		$position = (int) $wpdb->get_var( $wpdb->prepare( "SELECT COALESCE(MAX(position), 0) FROM $nodes WHERE parent_id = %d", $parent['id'] ) ) + 1;

		$data    = array(
			'project_id'  => $parent['project_id'],
			'parent_id'   => $parent['id'],
			'depth'       => $depth,
			'title'       => $title,
			'position'    => $position,
			'is_archived' => 0,
			'created_by'  => $user_id,
			'created_at'  => $now,
			'updated_at'  => $now,
		);
		$formats = array( '%d', '%d', '%d', '%s', '%d', '%d', '%d', '%s', '%s' );
		if ( $depth >= 2 ) {
			$data['status'] = 'none';
			$formats[]      = '%s';
		}
		if ( 2 === $depth ) {
			$data['board_position'] = self::board_tail( $parent['project_id'], 'none' );
			$formats[]              = '%d';
		}

		self::ok( $wpdb->insert( $nodes, $data, $formats ) );
		$id = (int) $wpdb->insert_id;
		self::touch( $parent['project_id'] );
		return $id;
	}

	/**
	 * Правка полей. Статус — только у задач и подзадач, метка — у проекта, задач и подзадач, цвет и группа — только у проекта,
	 * скрытие от клиентов — не у проекта.
	 *
	 * @param int                 $id     Узел.
	 * @param array<string,mixed> $fields title, status, flag ('none' — без метки), color, group_id, client_hidden; уже проверены схемой.
	 *                                    Календарь (ключ есть — поле меняется, null — очистить): due_on, estimate_min, category_id; calendar_off (bool). Тип проекта: type_id. Блоки правой колонки проекта: blocks (materials, payments, fact, links — bool). «Обсуждения» и «Файлы» проекта: tabs (talk, files — bool).
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function update( int $id, array $fields ) {
		$node = self::row( $id );
		if ( ! $node ) {
			return Rest\Base::not_found( 'Не найдено. Обнови страницу.' );
		}
		if ( self::is_hidden( $node ) ) {
			return self::conflict( 'office_archived', 'Это в архиве. Сначала верни.' );
		}

		$data    = array();
		$formats = array();

		if ( isset( $fields['title'] ) ) {
			$data['title'] = $fields['title'];
			$formats[]     = '%s';
		}
		if ( isset( $fields['status'] ) && $node['depth'] < 2 ) {
			return self::bad( 'office_no_status', 'Статус есть только у задач и подзадач.' );
		}
		if ( isset( $fields['flag'] ) && 1 === $node['depth'] ) {
			return self::bad( 'office_no_status', 'Метка есть у проекта, задач и подзадач.' );
		}
		if ( isset( $fields['color'] ) && 0 !== $node['depth'] ) {
			return self::bad( 'office_no_color', 'Цвет есть только у проекта.' );
		}
		if ( isset( $fields['status'] ) || isset( $fields['flag'] ) || isset( $fields['color'] ) ) {
			if ( isset( $fields['status'] ) ) {
				$data['status'] = $fields['status'];
				$formats[]      = '%s';
				$place          = self::status_position( $node, $fields['status'] );
				if ( null !== $place ) {
					$data['position'] = $place;
					$formats[]        = '%d';
				}
				if ( 2 === $node['depth'] && ( $node['status'] ?? 'none' ) !== $fields['status'] ) {
					// В новой колонке задача встаёт в конец (ТЗ, 3.1).
					$data['board_position'] = self::board_tail( $node['project_id'], $fields['status'] );
					$formats[]              = '%d';
				}
			}
			if ( isset( $fields['flag'] ) ) {
				$data['flag'] = 'none' === $fields['flag'] ? null : $fields['flag'];
				$formats[]    = '%s';
			}
			if ( isset( $fields['color'] ) ) {
				$data['color'] = 'none' === $fields['color'] ? null : $fields['color'];
				$formats[]     = '%s';
			}
		}
		$pin = null;
		if ( isset( $fields['pinned'] ) ) {
			if ( $node['depth'] < 2 ) {
				return self::bad( 'office_no_pin', 'Закрепить можно задачу или подзадачу.' );
			}
			$pin = (bool) $fields['pinned'];
			if ( $pin === $node['is_pinned'] ) {
				$pin = null;
			}
		}
		if ( isset( $fields['client_hidden'] ) ) {
			if ( $node['depth'] < 1 ) {
				return self::bad( 'office_no_client_flag', 'Скрыть от клиентов можно направление, задачу или подзадачу, проект нельзя.' );
			}
			$data['client_hidden'] = $fields['client_hidden'] ? 1 : 0;
			$formats[]             = '%d';
		}
		if ( isset( $fields['group_id'] ) ) {
			if ( 0 !== $node['depth'] ) {
				return self::bad( 'office_no_group', 'Группа есть только у проекта.' );
			}
			if ( ! Groups::exists( (int) $fields['group_id'] ) ) {
				return self::bad( 'office_bad_group', 'Такой группы нет. Обнови страницу.' );
			}
			$data['group_id'] = (int) $fields['group_id'];
			$formats[]        = '%d';
			// В другой группе проект встаёт первым (DECISIONS № 385).
			if ( $data['group_id'] !== $node['group_id'] ) {
				$data['position'] = Projects::top_position( $data['group_id'], $id );
				$formats[]        = '%d';
			}
		}
		$plan = self::plan_fields( $node, $fields );
		if ( is_wp_error( $plan ) ) {
			return $plan;
		}
		foreach ( $plan as $key => $value ) {
			$data[ $key ] = $value;
			$formats[]    = in_array( $key, array( 'due_on' ), true ) ? '%s' : '%d';
		}
		if ( ! $data && ! isset( $fields['pinned'] ) ) {
			return self::bad( 'office_nothing', 'Нечего сохранять.' );
		}
		// Видимость, закрепление, цвет и метка проекта правкой не считаются: время узла и активность проекта не меняются.
		// То же срок, оценка, категория, «не показывать в календаре» (ТЗ, 11.2) и блоки правой колонки проекта.
		$quiet     = array_merge( 0 === $node['depth'] ? array( 'client_hidden', 'color', 'flag' ) : array( 'client_hidden' ), array_keys( $plan ) );
		$flag_only = ! array_diff( array_keys( $data ), $quiet );

		global $wpdb;
		if ( ! $flag_only ) {
			$data['updated_at'] = Schema::now();
			$formats[]          = '%s';
		}

		if ( $data && false === $wpdb->update( Schema::table( 'nodes' ), $data, array( 'id' => $id ), $formats, array( '%d' ) ) ) {
			return Rest\Base::db_error();
		}
		if ( null !== $pin ) {
			$done = self::transaction(
				static function () use ( $node, $pin ) {
					self::set_pinned( $node, $pin );
					return true;
				}
			);
			if ( is_wp_error( $done ) ) {
				return $done;
			}
		}
		if ( ! $flag_only ) {
			self::touch( $node['project_id'] );
		}
		// «Готово» в любом месте приложения закрывает блоки календаря задачи (ТЗ, 11.3).
		if ( 'done' === ( $data['status'] ?? '' ) && 'done' !== ( $node['status'] ?? 'none' ) ) {
			Blocks::close_target( 'node', $id );
		}
		// Журнал активности для «Сделано по неделям» проекта (ТЗ, 11.13): только смена статуса у задачи и подзадачи.
		if ( $node['depth'] >= 2 && isset( $data['status'] ) && ( $node['status'] ?? 'none' ) !== $data['status'] ) {
			if ( 'done' === $data['status'] ) {
				Activity::record( get_current_user_id(), $id, true );
			} elseif ( 'done' === ( $node['status'] ?? 'none' ) ) {
				Activity::record( get_current_user_id(), $id, false );
			}
		}
		return self::get( $id ) ?? Rest\Base::db_error();
	}

	/**
	 * Поля календаря из запроса: срок — у проекта, задачи и подзадачи; оценка — у задачи и подзадачи; категория и
	 * «не показывать в календаре» — у проекта.
	 *
	 * @param array<string,mixed> $node   Узел.
	 * @param array<string,mixed> $fields Поля запроса.
	 * @return array<string,mixed>|\WP_Error Столбцы для записи.
	 */
	private static function plan_fields( array $node, array $fields ) {
		$out = array();
		if ( array_key_exists( 'due_on', $fields ) ) {
			if ( 1 === $node['depth'] ) {
				return self::bad( 'office_no_due', 'Срок есть у проекта, задач и подзадач.' );
			}
			$due = null === $fields['due_on'] || '' === $fields['due_on'] ? null : Calendar::date( $fields['due_on'] );
			if ( null === $due && null !== $fields['due_on'] && '' !== $fields['due_on'] ) {
				return self::bad( 'office_bad_date', 'Срок: нужна дата.' );
			}
			$out['due_on'] = $due;
		}
		if ( array_key_exists( 'estimate_min', $fields ) ) {
			if ( $node['depth'] < 2 ) {
				return self::bad( 'office_no_estimate', 'Оценка есть только у задач и подзадач.' );
			}
			$estimate = null === $fields['estimate_min'] ? null : (int) $fields['estimate_min'];
			if ( null !== $estimate && ( $estimate < self::ESTIMATE_MIN || $estimate > self::ESTIMATE_MAX ) ) {
				return self::bad( 'office_bad_estimate', sprintf( 'Оценка: от %d минут до %d часов.', self::ESTIMATE_MIN, self::ESTIMATE_MAX / 60 ) );
			}
			$out['estimate_min'] = $estimate;
		}
		if ( array_key_exists( 'category_id', $fields ) ) {
			if ( 0 !== $node['depth'] ) {
				return self::bad( 'office_no_category', 'Категория есть только у проекта: задачи берут её у него.' );
			}
			$category = null === $fields['category_id'] ? null : (int) $fields['category_id'];
			if ( null !== $category && ! Categories::exists( $category ) ) {
				return self::bad( 'office_bad_category', 'Такой категории нет. Обнови страницу.' );
			}
			$out['category_id'] = $category;
		}
		if ( array_key_exists( 'type_id', $fields ) ) {
			if ( 0 !== $node['depth'] ) {
				return self::bad( 'office_no_type', 'Тип есть только у проекта.' );
			}
			$type = null === $fields['type_id'] ? null : (int) $fields['type_id'];
			if ( null !== $type && ! Project_Types::exists( $type ) ) {
				return self::bad( 'office_bad_type', 'Такого типа нет. Обнови страницу.' );
			}
			$out['type_id'] = $type;
		}
		if ( isset( $fields['calendar_off'] ) ) {
			if ( 0 !== $node['depth'] ) {
				return self::bad( 'office_no_calendar_flag', '«Не показывать в календаре» есть только у проекта.' );
			}
			$out['calendar_off'] = $fields['calendar_off'] ? 1 : 0;
		}
		if ( isset( $fields['blocks'] ) ) {
			if ( 0 !== $node['depth'] ) {
				return self::bad( 'office_no_blocks', 'Блоки правой колонки настраиваются только у проекта.' );
			}
			foreach ( Projects::BLOCKS as $key => $column ) {
				if ( isset( $fields['blocks'][ $key ] ) ) {
					$out[ $column ] = $fields['blocks'][ $key ] ? 1 : 0;
				}
			}
			if ( ! array_intersect_key( $fields['blocks'], Projects::BLOCKS ) ) {
				return self::bad( 'office_nothing', 'Нечего сохранять.' );
			}
		}
		if ( isset( $fields['tabs'] ) ) {
			if ( 0 !== $node['depth'] ) {
				return self::bad( 'office_no_tabs', '«Обсуждения» и «Файлы» настраиваются только у проекта.' );
			}
			foreach ( Projects::TABS as $key => $column ) {
				if ( isset( $fields['tabs'][ $key ] ) ) {
					$out[ $column ] = $fields['tabs'][ $key ] ? 1 : 0;
				}
			}
			if ( ! array_intersect_key( $fields['tabs'], Projects::TABS ) ) {
				return self::bad( 'office_nothing', 'Нечего сохранять.' );
			}
		}
		return $out;
	}

	/**
	 * Перенос и порядок. Направление — только под проект, задача — под направление или задачу.
	 * Узел встаёт перед соседом $before_id или в конец. При смене проекта пересчитываются
	 * project_id и depth у всего поддерева, а также project_id его заметок и файлов.
	 *
	 * @param int      $id        Узел.
	 * @param int      $parent_id Новый родитель.
	 * @param int|null $before_id Сосед, перед которым встать; null — в конец.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function move( int $id, int $parent_id, ?int $before_id ) {
		$node = self::row( $id );
		if ( ! $node ) {
			return Rest\Base::not_found( 'Не найдено. Обнови страницу.' );
		}
		if ( 0 === $node['depth'] ) {
			return self::bad( 'office_bad_move', 'Проект не переносится.' );
		}
		$old_map = self::project_rows( $node['project_id'] );
		if ( self::is_hidden( $node, $old_map ) ) {
			return self::conflict( 'office_archived', 'Это в архиве. Сначала верни.' );
		}

		$parent = self::row( $parent_id );
		if ( ! $parent ) {
			return Rest\Base::not_found( 'Место назначения не найдено. Обнови страницу.' );
		}
		$new_map = $parent['project_id'] === $node['project_id'] ? $old_map : self::project_rows( $parent['project_id'] );
		if ( self::is_hidden( $parent, $new_map ) ) {
			return self::conflict( 'office_archived', 'Место назначения в архиве.' );
		}
		if ( 1 === $node['depth'] && 0 !== $parent['depth'] ) {
			return self::bad( 'office_bad_move', 'Направление может лежать только в проекте.' );
		}
		if ( $node['depth'] >= 2 && $parent['depth'] < 1 ) {
			return self::bad( 'office_bad_move', 'Задача лежит в направлении или в другой задаче.' );
		}

		$subtree = self::subtree_ids( $id, $old_map );
		if ( in_array( $parent_id, $subtree, true ) ) {
			return self::bad( 'office_bad_move', 'Нельзя перенести внутрь самого себя.' );
		}

		$delta     = $parent['depth'] + 1 - $node['depth'];
		$max_depth = max( array_map( static fn( $sid ) => $old_map[ $sid ]['depth'], $subtree ) );
		if ( $max_depth + $delta > self::MAX_DEPTH ) {
			return self::bad( 'office_too_deep', 'Слишком глубокая вложенность.' );
		}

		$siblings = array_values(
			array_filter(
				$new_map,
				static fn( $n ) => $n['parent_id'] === $parent_id && $n['id'] !== $id
			)
		);
		usort( $siblings, array( self::class, 'by_position' ) );
		$order = array_column( $siblings, 'id' );

		if ( null !== $before_id ) {
			$at = array_search( $before_id, $order, true );
			if ( false === $at ) {
				return self::conflict( 'office_stale', 'Порядок устарел. Обнови страницу.' );
			}
			array_splice( $order, (int) $at, 0, array( $id ) );
		} else {
			$order[] = $id;
		}
		// Закреплённые остаются первыми: тот, кто встал не по своей стороне границы, садится у границы.
		$pin   = static fn( int $sid ): bool => $sid === $id ? $node['is_pinned'] : (bool) ( $new_map[ $sid ]['is_pinned'] ?? false );
		$order = array_merge( array_values( array_filter( $order, $pin ) ), array_values( array_filter( $order, static fn( int $sid ): bool => ! $pin( $sid ) ) ) );

		global $wpdb;
		$nodes     = Schema::table( 'nodes' );
		$old_pid   = $node['project_id'];
		$new_pid   = $parent['project_id'];
		$positions = array_column( $siblings, 'position', 'id' );
		$ids_sql   = self::ids_sql( $subtree );
		$now       = Schema::now();
		// Перенос не открывает скрытое: узел, который был закрыт от клиентов, остаётся закрытым и на новом месте (№ 288).
		$keep_hidden = ! $node['client_hidden'] && self::is_client_closed( $node, $old_map ) && ! self::is_client_closed( $parent, $new_map );
		$entering    = 2 === $parent['depth'] + 1 && ( 2 !== $node['depth'] || $old_pid !== $new_pid );
		$tail        = $entering ? self::board_tail( $new_pid, (string) ( $node['status'] ?? 'none' ) ) : null;

		return self::transaction(
			static function () use ( $wpdb, $nodes, $id, $parent_id, $order, $positions, $ids_sql, $subtree, $delta, $old_pid, $new_pid, $now, $tail, $keep_hidden ) {
				if ( 0 !== $delta || $old_pid !== $new_pid ) {
					self::ok( $wpdb->query( $wpdb->prepare( "UPDATE $nodes SET project_id = %d, depth = depth + %d WHERE id IN ($ids_sql)", $new_pid, $delta ) ) );
				}
				if ( $old_pid !== $new_pid ) {
					// Разделы чек-листа переехавших задач уходят в чек-лист нового проекта; ссылки пунктов через границу проектов обнуляются.
					Checklists::on_move( $subtree, $new_pid );
					foreach ( array( 'notes', 'files', 'comments' ) as $table ) {
						$name = Schema::table( $table );
						self::ok( $wpdb->query( $wpdb->prepare( "UPDATE $name SET project_id = %d WHERE node_id IN ($ids_sql)", $new_pid ) ) );
					}
				}
				$fields  = array(
					'parent_id'  => $parent_id,
					'updated_at' => $now,
				);
				$formats = array( '%d', '%s' );
				if ( null !== $tail ) {
					// Задача пришла на доску: из другого проекта или с глубины подзадачи, встаёт в конец колонки.
					$fields['board_position'] = $tail;
					$formats[]                = '%d';
				}
				if ( $keep_hidden ) {
					$fields['client_hidden'] = 1;
					$formats[]               = '%d';
				}
				self::ok( $wpdb->update( $nodes, $fields, array( 'id' => $id ), $formats, array( '%d' ) ) );

				foreach ( $order as $i => $sid ) {
					if ( ( $positions[ $sid ] ?? null ) !== $i + 1 ) {
						self::ok( $wpdb->update( $nodes, array( 'position' => $i + 1 ), array( 'id' => $sid ), array( '%d' ), array( '%d' ) ) );
					}
				}

				self::touch( $old_pid, $new_pid );
				return self::get( $id );
			}
		);
	}

	/**
	 * Раскладка направлений проекта: колонка (0 — левая, 1 — нижняя строка правой колонки) и порядок внутри. Порядок направлений
	 * на сервере по-прежнему один (`position`): левая колонка, затем правая, так его видят телефон и клиент. Списки должны
	 * вместе содержать все активные направления проекта, иначе 409 и страницу надо обновить. Позиции перераздаются среди тех же
	 * мест, которые занимали активные направления, поэтому архивные направления остаются на своих местах.
	 *
	 * @param int       $project_id Проект.
	 * @param list<int> $left       Направления левой колонки по порядку.
	 * @param list<int> $right      Направления правой колонки по порядку.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function layout( int $project_id, array $left, array $right ) {
		$project = self::row( $project_id );
		if ( ! $project || 0 !== $project['depth'] ) {
			return Rest\Base::not_found( 'Проект не найден. Обнови страницу.' );
		}
		$left  = array_map( 'intval', $left );
		$right = array_map( 'intval', $right );
		$given = array_merge( $left, $right );
		if ( count( array_unique( $given ) ) !== count( $given ) ) {
			return self::bad( 'office_bad_layout', 'Направление указано дважды.' );
		}

		global $wpdb;
		$nodes = Schema::table( 'nodes' );

		return self::transaction(
			static function () use ( $wpdb, $nodes, $project_id, $left, $right, $given ) {
				$rows = $wpdb->get_results( $wpdb->prepare( "SELECT id, position, is_archived FROM $nodes WHERE parent_id = %d AND depth = 1 ORDER BY position, id FOR UPDATE", $project_id ), ARRAY_A );
				$live = array();
				$slot = array();
				foreach ( $rows ? $rows : array() as $row ) {
					if ( (int) $row['is_archived'] ) {
						continue;
					}
					$live[] = (int) $row['id'];
					$slot[] = (int) $row['position'];
				}
				$sorted = $given;
				sort( $sorted );
				sort( $live );
				if ( $sorted !== $live ) {
					return self::conflict( 'office_stale', 'Состав направлений изменился. Обнови страницу.' );
				}
				$now = Schema::now();
				foreach ( $given as $i => $id ) {
					self::ok(
						$wpdb->update(
							$nodes,
							array(
								'position'   => $slot[ $i ],
								'dir_col'    => in_array( $id, $left, true ) ? 0 : 1,
								'updated_at' => $now,
							),
							array( 'id' => $id ),
							array( '%d', '%d', '%s' ),
							array( '%d' )
						)
					);
				}
				self::touch( $project_id );
				return array(
					'left'  => $left,
					'right' => $right,
				);
			}
		);
	}

	/**
	 * Миграция схемы 25: колонки направлений. До неё порядок на сервере был один, а колонки собирал браузер, разделяя
	 * список там, где высоты (число задач плюс три) ближе всего. Так же делим и здесь: первые направления становятся левой
	 * колонкой, остальные — нижней строкой правой. Порядок не меняется, данные не теряются.
	 */
	public static function seed_dir_cols(): void {
		global $wpdb;
		$nodes   = Schema::table( 'nodes' );
		$rows    = $wpdb->get_results( "SELECT id, parent_id FROM $nodes WHERE depth = 1 AND is_archived = 0 ORDER BY parent_id, position, id", ARRAY_A );
		$tasks   = $wpdb->get_results( "SELECT parent_id, COUNT(*) AS n FROM $nodes WHERE depth = 2 AND is_archived = 0 GROUP BY parent_id", OBJECT_K );
		$by_proj = array();
		foreach ( $rows ? $rows : array() as $row ) {
			$by_proj[ (int) $row['parent_id'] ][] = (int) $row['id'];
		}
		foreach ( $by_proj as $ids ) {
			$weights = array_map( static fn( $id ) => 3 + (int) ( $tasks[ $id ]->n ?? 0 ), $ids );
			$all     = array_sum( $weights );
			$best    = 1;
			$gap     = PHP_INT_MAX;
			$left    = 0;
			foreach ( $weights as $i => $w ) {
				$left += $w;
				if ( abs( $all - 2 * $left ) < $gap ) {
					$gap  = abs( $all - 2 * $left );
					$best = $i + 1;
				}
			}
			foreach ( array(
				0 => array_slice( $ids, 0, $best ),
				1 => array_slice( $ids, $best ),
			) as $col => $part ) {
				if ( $part ) {
					$list = implode( ',', array_map( 'intval', $part ) );
					$wpdb->query( "UPDATE $nodes SET dir_col = $col WHERE id IN ($list)" ); // phpcs:ignore WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- числа и список id приведены к int.
				}
			}
		}
	}

	/**
	 * В архив. Потомки свой флаг не меняют и скрываются вместе с узлом.
	 *
	 * @param int $id Узел.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function archive( int $id ) {
		$node = self::row( $id );
		if ( ! $node ) {
			return Rest\Base::not_found( 'Не найдено. Обнови страницу.' );
		}
		if ( self::is_hidden( $node ) ) {
			return self::conflict( 'office_archived', 'Уже в архиве.' );
		}
		return self::set_archived( $node, true );
	}

	/**
	 * Возврат из архива. Внутри архивного предка — отказ: узел остался бы невидимым.
	 *
	 * @param int $id Узел.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function restore( int $id ) {
		$node = self::row( $id );
		if ( ! $node ) {
			return Rest\Base::not_found( 'Не найдено. Обнови страницу.' );
		}
		if ( ! $node['is_archived'] ) {
			return self::conflict( 'office_not_archived', 'Это не в архиве.' );
		}
		$blocker = self::archived_ancestor( $id );
		if ( $blocker ) {
			return self::conflict( 'office_archived_parent', sprintf( 'Сначала верни «%s»: оно тоже в архиве.', $blocker['title'] ) );
		}
		return self::set_archived( $node, false );
	}

	/**
	 * Удаление навсегда, только из архива. Каскадом: поддерево, заметки, чек-листы с пунктами,
	 * записи файлов; у проекта ещё карточки сводной и участники. Одной транзакцией.
	 * Проект удаляется, только если $confirm совпадает с его названием.
	 *
	 * @param int    $id      Узел.
	 * @param string $confirm Название проекта, набранное для подтверждения.
	 * @return array{deleted:bool,id:int,nodes:int}|\WP_Error
	 */
	public static function delete( int $id, string $confirm = '' ) {
		$node = self::row( $id );
		if ( ! $node ) {
			return Rest\Base::not_found( 'Не найдено. Обнови страницу.' );
		}
		if ( ! $node['is_archived'] ) {
			return self::conflict( 'office_not_archived', 'Удалить можно только из архива.' );
		}
		if ( 0 === $node['depth'] && $confirm !== $node['title'] ) {
			return self::bad( 'office_confirm', 'Название проекта не совпадает.' );
		}

		return self::remove_tree( $node );
	}

	/**
	 * Удаляет архивный узел с поддеревом одной транзакцией, затем файлы с диска.
	 *
	 * @param array<string,mixed> $node Архивный узел.
	 * @return array{deleted:bool,id:int,nodes:int}|\WP_Error
	 */
	private static function remove_tree( array $node ) {
		$id = $node['id'];
		global $wpdb;
		$map     = self::project_rows( $node['project_id'] );
		$subtree = self::subtree_ids( $id, $map );
		$ids_sql = self::ids_sql( $subtree );
		$t       = array(
			'nodes'   => Schema::table( 'nodes' ),
			'notes'   => Schema::table( 'notes' ),
			'lists'   => Schema::table( 'checklists' ),
			'items'   => Schema::table( 'checklist_items' ),
			'files'   => Schema::table( 'files' ),
			'members' => Schema::table( 'project_members' ),
			'revs'    => Schema::table( 'note_revisions' ),
		);

		$result = self::transaction(
			static function () use ( $wpdb, $t, $node, $id, $subtree, $ids_sql ) {
				$is_project = 0 === $node['depth'];
				$note_sql   = "SELECT id FROM {$t['notes']} WHERE node_id IN ($ids_sql)" . ( $is_project ? $wpdb->prepare( ' OR project_id = %d', $id ) : '' );
				$file_sql   = "SELECT id, token FROM {$t['files']} WHERE node_id IN ($ids_sql) OR note_id IN ($note_sql)" . ( $is_project ? $wpdb->prepare( ' OR project_id = %d', $id ) : '' );

				$note_ids = array_map( 'intval', $wpdb->get_col( $note_sql ) );
				$list_ids = array_map( 'intval', $wpdb->get_col( "SELECT id FROM {$t['lists']} WHERE node_id IN ($ids_sql) OR task_id IN ($ids_sql)" ) );
				$files    = $wpdb->get_results( $file_sql, ARRAY_A );
				$tokens   = array_column( $files ? $files : array(), 'token' );

				if ( $list_ids ) {
					$lists_sql = self::ids_sql( $list_ids );
					self::ok( $wpdb->query( "DELETE FROM {$t['items']} WHERE checklist_id IN ($lists_sql)" ) );
				}
				Checklists::unlink_tasks( $subtree );
				if ( $note_ids ) {
					$notes_sql = self::ids_sql( $note_ids );
					self::ok( $wpdb->query( "UPDATE {$t['items']} SET note_id = NULL WHERE note_id IN ($notes_sql)" ) );
					self::ok( $wpdb->query( "DELETE FROM {$t['revs']} WHERE note_id IN ($notes_sql)" ) );
					self::ok( $wpdb->query( "DELETE FROM {$t['notes']} WHERE id IN ($notes_sql)" ) );
				}
				if ( $files ) {
					self::ok( $wpdb->query( 'DELETE FROM ' . $t['files'] . ' WHERE id IN (' . self::ids_sql( array_column( $files, 'id' ) ) . ')' ) );
				}
				self::ok( $wpdb->query( "DELETE FROM {$t['lists']} WHERE node_id IN ($ids_sql) OR task_id IN ($ids_sql)" ) );
				Comments::delete_for_nodes( $ids_sql );
				Blocks::delete_for( 'node_id', $subtree );
				Focus::delete_for_nodes( $subtree );
				Links::delete_for_nodes( $subtree );

				if ( $is_project ) {
					Materials::delete_for_project( $id );
					Payments::delete_for_project( $id );
					Tools::delete_for_project( $id );
					self::ok( $wpdb->query( $wpdb->prepare( "DELETE FROM {$t['members']} WHERE project_id = %d", $id ) ) );
				}

				self::ok( $wpdb->query( "DELETE FROM {$t['nodes']} WHERE id IN ($ids_sql)" ) );

				if ( ! $is_project ) {
					self::touch( $node['project_id'] );
				}
				return array(
					'deleted' => true,
					'id'      => $id,
					'nodes'   => count( $subtree ),
					'tokens'  => $tokens,
				);
			}
		);

		if ( is_wp_error( $result ) ) {
			return $result;
		}
		// Файлы с диска и опции проекта удаляются после фиксации транзакции (DECISIONS № 133).
		Files::unlink_tokens( $result['tokens'] );
		if ( 0 === $node['depth'] ) {
			Sections::delete_for_project( $node['id'] );
		}
		unset( $result['tokens'] );
		return $result;
	}

	/**
	 * Очистка архива: навсегда удаляет все архивные узлы с содержимым, по одному корню за транзакцию.
	 * Корень — архивный узел без архивного предка; вложенные архивные уходят вместе с ним. За вызов обрабатывается
	 * не больше $seconds секунд: остаток возвращается в `remaining`, повторный вызов продолжает с места остановки.
	 * Вернувшийся из архива за время очистки узел не удаляется.
	 *
	 * @param string $confirm Слово подтверждения, набранное владелицей.
	 * @param int    $seconds Бюджет времени одного вызова.
	 * @return array{roots:int,nodes:int,remaining:int}|\WP_Error
	 */
	public static function purge_archive( string $confirm, int $seconds = 15 ) {
		if ( mb_strtolower( Text::line( $confirm ) ) !== self::PURGE_WORD ) {
			return self::bad( 'office_confirm', 'Слово подтверждения не совпадает.' );
		}
		$seconds = (int) apply_filters( 'office_purge_seconds', $seconds );

		global $wpdb;
		$nodes = Schema::table( 'nodes' );
		$roots = array();
		foreach ( array_map( 'intval', (array) $wpdb->get_col( "SELECT DISTINCT project_id FROM $nodes WHERE is_archived = 1" ) ) as $pid ) { // phpcs:ignore WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- своя таблица.
			$map = self::project_rows( $pid );
			foreach ( $map as $row ) {
				if ( $row['is_archived'] && null === self::archived_ancestor( $row['id'], $map ) ) {
					$roots[] = $row['id'];
				}
			}
		}
		sort( $roots );

		$start = microtime( true );
		$done  = 0;
		$count = 0;
		foreach ( $roots as $root ) {
			if ( $done > 0 && microtime( true ) - $start > $seconds ) {
				break;
			}
			++$done;
			$row = self::row( $root );
			if ( ! $row || ! $row['is_archived'] ) {
				continue;
			}
			$result = self::remove_tree( $row );
			if ( is_wp_error( $result ) ) {
				return $result;
			}
			$count += $result['nodes'];
		}
		return array(
			'roots'     => $done,
			'nodes'     => $count,
			'remaining' => count( $roots ) - $done,
		);
	}

	/**
	 * Активное дерево проекта: направления, в них задачи и подзадачи. Узлы внутри архивных не попадают.
	 * У задач — прогресс чек-листов и счётчик подзадач, у направлений — счётчик задач.
	 *
	 * @param int $project_id Проект.
	 * @return list<array<string,mixed>> Направления.
	 */
	public static function tree( int $project_id ): array {
		$map  = self::project_rows( $project_id );
		$root = $map[ $project_id ] ?? null;
		if ( ! $root || 0 !== $root['depth'] ) {
			return array();
		}
		$dirs = self::build_branch( $map, $project_id, self::notes_open_only() );
		if ( self::implicit_id( $dirs ) ) {
			$dirs[0]['implicit'] = true;
		}
		return $dirs;
	}

	/**
	 * Неявное направление (DECISIONS № 719): единственное видимое направление проекта с названием «Общее». Экраны его не
	 * показывают, задачи выглядят лежащими прямо в проекте; в базе уровень остаётся.
	 *
	 * @param list<array<string,mixed>> $dirs Видимые направления проекта (у каждого id и title).
	 * @return int Id направления или 0.
	 */
	public static function implicit_id( array $dirs ): int {
		return 1 === count( $dirs ) && Projects::DEFAULT_DIRECTION === (string) $dirs[0]['title'] ? (int) $dirs[0]['id'] : 0;
	}

	/**
	 * Путь узла для крошек: предки без неявного направления.
	 *
	 * @param int                            $id  Узел.
	 * @param array<int,array<string,mixed>> $map Узлы проекта.
	 * @return list<array<string,mixed>>
	 */
	public static function path( int $id, array $map ): array {
		$ancestors = self::ancestors( $id, $map );
		$root      = $ancestors[0] ?? null;
		if ( ! $root || 0 !== (int) $root['depth'] ) {
			return $ancestors;
		}
		$skip = self::implicit_id( self::active_children( (int) $root['id'], $map ) );
		return $skip ? array_values( array_filter( $ancestors, static fn( $a ) => (int) $a['id'] !== $skip ) ) : $ancestors;
	}

	/**
	 * Активные дети узла с той же разметкой счётчиков, что в tree(). Для экрана задачи.
	 *
	 * @param int $id Узел.
	 * @return list<array<string,mixed>>
	 */
	public static function branch( int $id ): array {
		$row = self::row( $id );
		return $row ? self::build_branch( self::project_rows( $row['project_id'] ), $id, self::notes_open_only() ) : array();
	}

	/**
	 * Активные прямые дети узла в порядке списка (закреплённые первыми), без счётчиков. Для меню в крошках.
	 *
	 * @param int                            $parent_id Родитель.
	 * @param array<int,array<string,mixed>> $map       Узлы проекта.
	 * @return list<array{id:int,title:string,status:string,url:string}>
	 */
	public static function active_children( int $parent_id, array $map ): array {
		$manage = office_can_manage();
		$list   = array();
		foreach ( $map as $row ) {
			if ( $row['parent_id'] === $parent_id && ! $row['is_archived'] && ( $manage || ! $row['client_hidden'] ) ) {
				$list[] = $row;
			}
		}
		usort( $list, array( self::class, $manage ? 'by_pin_position' : 'by_position' ) );
		return array_map(
			static fn( $row ) => array(
				'id'     => $row['id'],
				'title'  => $row['title'],
				'status' => in_array( $row['status'], Projects::STATUSES, true ) ? $row['status'] : 'none',
				'url'    => self::url( $row ),
			),
			$list
		);
	}

	/**
	 * Счётчик заметок в дереве у клиента считает только открытые заметки, иначе число выдаёт скрытые.
	 */
	private static function notes_open_only(): bool {
		return ! office_can_manage();
	}

	/**
	 * Строит активное поддерево под $parent_id.
	 *
	 * @param array<int,array<string,mixed>> $map       Узлы проекта.
	 * @param int                            $parent_id Родитель.
	 * @param bool                           $open_only Считать только заметки, видимые клиенту.
	 * @return list<array<string,mixed>>
	 */
	private static function build_branch( array $map, int $parent_id, bool $open_only = false ): array {
		$project_id = (int) ( $map[ $parent_id ]['project_id'] ?? 0 );
		// Счётчик «сделано / всего» берётся из раздела задачи; клиент чек-листов не видит никогда (ТЗ, 11.6).
		$checks     = office_can_manage() ? Checklists::counts( $project_id ) : array();
		$notes      = self::note_counts( $project_id, $open_only );
		$talk       = Comments::counts( $project_id, get_current_user_id() );

		// Скрытое от клиентов в дерево клиента не попадает вместе со всем, что внутри: счётчики считаются по оставшемуся.
		$manage   = office_can_manage();
		$children = array();
		foreach ( $map as $row ) {
			if ( ! $row['is_archived'] && null !== $row['parent_id'] && ( $manage || ! $row['client_hidden'] ) ) {
				$children[ $row['parent_id'] ][] = $row;
			}
		}
		foreach ( $children as &$list ) {
			usort( $list, array( self::class, $manage ? 'by_pin_position' : 'by_position' ) );
		}
		unset( $list );
		$peeks = $manage ? self::previews( $project_id ) : array();

		$build = static function ( array $row, bool $above ) use ( &$build, $children, $checks, $notes, $talk, $manage, $peeks ): array {
			$closed = $above || $row['client_hidden'];
			$node   = self::shape( $row, $manage ? $closed : null );
			$kids   = array_map( static fn( $kid ) => $build( $kid, $closed ), $children[ $row['id'] ] ?? array() );
			$done   = count( array_filter( $kids, static fn( $k ) => 'done' === $k['status'] ) );
			$check  = $checks[ $row['id'] ] ?? array( 0, 0 );
			$own    = $talk[ $row['id'] ] ?? array( 0, 0 );
			$below  = array_sum( array_map( static fn( $k ) => $k['comments']['unread'] + $k['comments']['below'], $kids ) );
			$node  += array(
				'comments'  => array(
					'total'  => $own[0],
					'unread' => $own[1],
					'below'  => $below,
				),
				'checklist' => array(
					'done'  => $check[0],
					'total' => $check[1],
				),
				'subtasks'  => array(
					'done'  => $done,
					'total' => count( $kids ),
				),
				'notes'     => $notes[ $row['id'] ] ?? 0,
				'children'  => $kids,
			);
			if ( isset( $peeks[ $row['id'] ] ) ) {
				$node['preview'] = $peeks[ $row['id'] ];
			}
			return $node;
		};

		$above = $manage && isset( $map[ $parent_id ] ) && self::is_client_closed( $map[ $parent_id ], $map );
		return array_map( static fn( $row ) => $build( $row, $above ), $children[ $parent_id ] ?? array() );
	}

	/**
	 * Архив: узлы с флагом архива в доступных пользователю проектах, сверху последние.
	 * У каждого путь, число направлений и задач внутри и архивный предок, если он есть.
	 *
	 * @param int $user_id Пользователь.
	 * @return list<array<string,mixed>>
	 */
	public static function archived( int $user_id ): array {
		global $wpdb;
		$nodes   = Schema::table( 'nodes' );
		$project = $wpdb->get_col( "SELECT DISTINCT project_id FROM $nodes WHERE is_archived = 1" );

		$out = array();
		foreach ( array_map( 'intval', $project ? $project : array() ) as $pid ) {
			if ( ! office_can_read_project( $user_id, $pid ) ) {
				continue;
			}
			$map = self::project_rows( $pid );
			foreach ( $map as $row ) {
				if ( ! $row['is_archived'] ) {
					continue;
				}
				$ancestors = self::ancestors( $row['id'], $map );
				$blocker   = null;
				foreach ( array_reverse( $ancestors ) as $a ) {
					if ( $a['is_archived'] ) {
						$blocker = array(
							'id'    => $a['id'],
							'title' => $a['title'],
						);
						break;
					}
				}
				$item         = self::shape( $row );
				$item['path'] = array_map(
					static fn( $a ) => array(
						'id'    => $a['id'],
						'title' => $a['title'],
						'depth' => $a['depth'],
					),
					self::path( $row['id'], $map )
				);
				// Неявное «Общее» архивного проекта направлением не считается (№ 719).
				$skip   = 0 === (int) $row['depth'] ? self::implicit_id( self::active_children( $row['id'], $map ) ) : 0;
				$inside = array( 0, 0 );
				foreach ( self::subtree_ids( $row['id'], $map ) as $sid ) {
					if ( $sid !== $row['id'] && $sid !== $skip ) {
						++$inside[ 1 === $map[ $sid ]['depth'] ? 0 : 1 ];
					}
				}
				$item['inside']  = array(
					'directions' => $inside[0],
					'tasks'      => $inside[1],
				);
				$item['blocked'] = $blocker;
				$out[]           = $item;
			}
		}

		usort(
			$out,
			static fn( $a, $b ) => array( $b['archived_at'], $b['id'] ) <=> array( $a['archived_at'], $a['id'] )
		);
		return $out;
	}

	/**
	 * Время последнего изменения внутри проектов.
	 *
	 * @param int ...$project_ids Проекты.
	 */
	public static function touch( int ...$project_ids ): void {
		$project_ids = array_unique( array_filter( $project_ids ) );
		if ( ! $project_ids ) {
			return;
		}
		global $wpdb;
		$nodes = Schema::table( 'nodes' );
		$in    = self::ids_sql( $project_ids );
		$wpdb->query( $wpdb->prepare( "UPDATE $nodes SET activity_at = %s WHERE depth = 0 AND id IN ($in)", Schema::now() ) );
	}

	/**
	 * Адрес узла: проект и задача — свой экран, направление — секция на экране проекта.
	 *
	 * @param array<string,mixed> $row Узел.
	 */
	public static function url( array $row ): string {
		return match ( true ) {
			0 === $row['depth'] => Projects::url( $row['id'] ),
			1 === $row['depth'] => Projects::url( $row['project_id'] ) . '#d' . $row['id'],
			default             => home_url( '/task/' . $row['id'] . '/' ),
		};
	}

	/**
	 * Узел для ответа API.
	 *
	 * @param array<string,mixed> $row    Строка после cast().
	 * @param bool|null           $closed Закрыт ли узел от клиентов (свой флаг или у предка); null — не показывать.
	 * @return array<string,mixed>
	 */
	public static function shape( array $row, ?bool $closed = null ): array {
		$task     = $row['depth'] >= 2;
		$has_flag = $task || ( 0 === $row['depth'] && office_can_manage() );
		$out      = array(
			'id'          => $row['id'],
			'project_id'  => $row['project_id'],
			'parent_id'   => $row['parent_id'],
			'depth'       => $row['depth'],
			'title'       => $row['title'],
			'status'      => $task ? ( in_array( $row['status'], Projects::STATUSES, true ) ? $row['status'] : 'none' ) : null,
			'flag'        => $has_flag ? ( in_array( $row['flag'], self::FLAGS, true ) ? $row['flag'] : 'none' ) : null,
			'position'    => $row['position'],
			'archived'    => $row['is_archived'],
			'archived_at' => self::iso( $row['archived_at'] ),
			'created_at'  => self::iso( $row['created_at'] ),
			'updated_at'  => self::iso( $row['updated_at'] ),
			'url'         => self::url( $row ),
		);
		if ( 0 === $row['depth'] ) {
			$out['group_id'] = $row['group_id'];
			if ( office_can_manage() ) {
				$out['color'] = in_array( $row['color'] ?? null, Projects::STATUSES, true ) ? $row['color'] : 'none';
				// Календарь закрыт от клиентов целиком: срок, оценка, категория и признак им не отдаются (№ 414, 439).
				$out['due_on']       = $row['due_on'];
				$out['category_id']  = $row['category_id'];
				$out['type_id']      = $row['type_id'];
				$out['calendar_off'] = $row['calendar_off'];
				$out['blocks']       = Projects::blocks( $row );
				$out['tabs']         = Projects::tabs( $row );
			}
		}
		if ( $task && office_can_manage() ) {
			$out['pinned']       = $row['is_pinned'];
			$out['due_on']       = $row['due_on'];
			$out['estimate_min'] = $row['estimate_min'];
		}
		if ( 1 === $row['depth'] && office_can_manage() ) {
			$out['dir_col'] = $row['dir_col'] ? 1 : 0;
		}
		if ( $row['depth'] >= 1 && office_can_manage() ) {
			$out['client_hidden'] = $row['client_hidden'];
			if ( null !== $closed ) {
				$out['client_closed'] = $closed;
			}
		}
		return $out;
	}

	/**
	 * Id узла и всех его потомков.
	 *
	 * @param int                            $id  Узел.
	 * @param array<int,array<string,mixed>> $map Узлы проекта.
	 * @return list<int>
	 */
	private static function subtree_ids( int $id, array $map ): array {
		$children = array();
		foreach ( $map as $row ) {
			if ( null !== $row['parent_id'] ) {
				$children[ $row['parent_id'] ][] = $row['id'];
			}
		}
		$out   = array();
		$queue = array( $id );
		while ( $queue ) {
			$cur = array_shift( $queue );
			if ( isset( $out[ $cur ] ) ) {
				continue;
			}
			$out[ $cur ] = $cur;
			array_push( $queue, ...( $children[ $cur ] ?? array() ) );
		}
		return array_values( $out );
	}

	/**
	 * Предпросмотр поста для списка задач (только владелице): закреплённый пост задачи, иначе первый по времени.
	 * HTML для показа, не длиннее PREVIEW_CHARS знаков текста.
	 *
	 * @param int $project_id Проект.
	 * @return array<int,string> Узел => HTML.
	 */
	private static function previews( int $project_id ): array {
		global $wpdb;
		$notes = Schema::table( 'notes' );
		$rows  = $wpdb->get_results(
			$wpdb->prepare( "SELECT node_id, id FROM $notes WHERE project_id = %d AND scope = 'task' ORDER BY node_id, is_pinned DESC, created_at, id", $project_id ),
			ARRAY_A
		);
		$pick  = array();
		foreach ( $rows ? $rows : array() as $r ) {
			$pick[ (int) $r['node_id'] ] ??= (int) $r['id'];
		}
		if ( ! $pick ) {
			return array();
		}
		$ids  = self::ids_sql( array_values( $pick ) );
		$html = $wpdb->get_results( "SELECT id, title, content_html FROM $notes WHERE id IN ($ids)", OBJECT_K ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- id приведены к числам в ids_sql().
		$out  = array();
		foreach ( $pick as $node_id => $note_id ) {
			$row = $html[ $note_id ] ?? null;
			if ( ! $row ) {
				continue;
			}
			$body = Sanitizer::is_blank( (string) $row->content_html )
				? ( '' !== (string) $row->title ? '<p>' . esc_html( (string) $row->title ) . '</p>' : '' )
				: Sanitizer::preview( (string) $row->content_html, self::PREVIEW_CHARS );
			if ( '' !== $body ) {
				$out[ $node_id ] = $body;
			}
		}
		return $out;
	}

	/**
	 * Число заметок по узлам проекта.
	 *
	 * @param int  $project_id Проект.
	 * @param bool $open_only  Только видимые клиенту.
	 * @return array<int,int>
	 */
	private static function note_counts( int $project_id, bool $open_only ): array {
		global $wpdb;
		$notes = Schema::table( 'notes' );
		$rows  = $wpdb->get_results(
			$wpdb->prepare(
				"SELECT node_id, COUNT(*) AS total FROM $notes WHERE project_id = %d AND scope = 'task'" . ( $open_only ? ' AND client_visible = 1' : '' ) . ' GROUP BY node_id',
				$project_id
			),
			ARRAY_A
		);
		$out   = array();
		foreach ( $rows ? $rows : array() as $row ) {
			$out[ (int) $row['node_id'] ] = (int) $row['total'];
		}
		return $out;
	}

	/**
	 * Ставит или снимает флаг архива.
	 *
	 * @param array<string,mixed> $node     Узел.
	 * @param bool                $archived В архив или из архива.
	 * @return array<string,mixed>|\WP_Error
	 */
	private static function set_archived( array $node, bool $archived ) {
		global $wpdb;
		$now     = Schema::now();
		$data    = array(
			'is_archived' => $archived ? 1 : 0,
			'archived_at' => $archived ? $now : null,
			'updated_at'  => $now,
		);
		$formats = array( '%d', '%s', '%s' );
		// Проект из архива возвращается первым в своей группе (DECISIONS № 385).
		if ( ! $archived && 0 === $node['depth'] ) {
			$data['position'] = Projects::top_position( (int) $node['group_id'], $node['id'] );
			$formats[]        = '%d';
		}
		// Задача или направление в архиве: пункты чек-листа проекта перестают на неё ссылаться (возврат ссылки не восстанавливает).
		// Проект уходит в архив целиком вместе со своим чек-листом, поэтому его ссылки остаются.
		$unlink = $archived && $node['depth'] > 0 ? self::subtree_ids( $node['id'], self::project_rows( $node['project_id'] ) ) : array();
		$result = self::transaction(
			static function () use ( $wpdb, $data, $formats, $node, $unlink ) {
				self::ok( $wpdb->update( Schema::table( 'nodes' ), $data, array( 'id' => $node['id'] ), $formats, array( '%d' ) ) );
				if ( $unlink ) {
					Checklists::unlink_tasks( $unlink );
				}
				return true;
			}
		);
		if ( is_wp_error( $result ) ) {
			return $result;
		}
		self::touch( $node['project_id'] );
		return self::get( $node['id'] ) ?? Rest\Base::db_error();
	}

	/**
	 * Выполняет работу в транзакции. Ошибка запроса откатывает всё.
	 *
	 * @param callable $work Работа; бросает Db_Failure при ошибке запроса.
	 * @return mixed|\WP_Error
	 */
	private static function transaction( callable $work ) {
		return Db::transaction( $work );
	}

	/**
	 * Проверка результата запроса внутри транзакции.
	 *
	 * @param mixed $result Ответ $wpdb.
	 * @throws Db_Failure Если запрос не выполнился.
	 */
	private static function ok( $result ): void {
		if ( false === $result ) {
			throw new Db_Failure();
		}
	}

	/**
	 * Список id для IN (): только целые числа.
	 *
	 * @param int[] $ids Id.
	 */
	private static function ids_sql( array $ids ): string {
		$ids = array_map( 'intval', $ids );
		return $ids ? implode( ',', $ids ) : '0';
	}

	/**
	 * Порядок соседей: position, затем id.
	 *
	 * @param array<string,mixed> $a Узел.
	 * @param array<string,mixed> $b Узел.
	 */
	private static function by_position( array $a, array $b ): int {
		return array( $a['position'], $a['id'] ) <=> array( $b['position'], $b['id'] );
	}

	/**
	 * Порядок соседей у владелицы: закреплённые первыми, затем position и id. Клиент закрепления не видит и порядок держит по position.
	 *
	 * @param array<string,mixed> $a Узел.
	 * @param array<string,mixed> $b Узел.
	 */
	private static function by_pin_position( array $a, array $b ): int {
		return array( $a['is_pinned'] ? 0 : 1, $a['position'], $a['id'] ) <=> array( $b['is_pinned'] ? 0 : 1, $b['position'], $b['id'] );
	}

	/**
	 * Типы полей строки.
	 *
	 * @param array<string,mixed> $row Строка из базы.
	 * @return array<string,mixed>
	 */
	private static function cast( array $row ): array {
		foreach ( array( 'id', 'project_id', 'depth', 'position', 'board_position' ) as $key ) {
			$row[ $key ] = (int) $row[ $key ];
		}
		foreach ( array( 'parent_id', 'group_id', 'category_id', 'type_id', 'estimate_min' ) as $key ) {
			$row[ $key ] = null === ( $row[ $key ] ?? null ) ? null : (int) $row[ $key ];
		}
		$row['dir_col']       = (int) ( $row['dir_col'] ?? 0 );
		$row['due_on']        = empty( $row['due_on'] ) ? null : (string) $row['due_on'];
		$row['calendar_off']  = (bool) (int) ( $row['calendar_off'] ?? 0 );
		$row['title']         = (string) $row['title'];
		$row['is_archived']   = (bool) (int) $row['is_archived'];
		$row['client_hidden'] = (bool) (int) ( $row['client_hidden'] ?? 0 );
		$row['is_pinned']     = (bool) (int) ( $row['is_pinned'] ?? 0 );
		return $row;
	}

	/**
	 * DATETIME в UTC → ISO 8601.
	 *
	 * @param string|null $value Значение из базы.
	 */
	private static function iso( ?string $value ): ?string {
		return $value ? str_replace( ' ', 'T', $value ) . 'Z' : null;
	}

	/**
	 * Ошибка 400.
	 *
	 * @param string $code    Код.
	 * @param string $message Сообщение.
	 */
	private static function bad( string $code, string $message ): \WP_Error {
		return new \WP_Error( $code, $message, array( 'status' => 400 ) );
	}

	/**
	 * Ошибка 409.
	 *
	 * @param string $code    Код.
	 * @param string $message Сообщение.
	 */
	private static function conflict( string $code, string $message ): \WP_Error {
		return new \WP_Error( $code, $message, array( 'status' => 409 ) );
	}
}
