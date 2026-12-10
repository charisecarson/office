<?php
/**
 * Проекты: корни дерева узлов.
 *
 * @package Office\Core
 */

namespace Office\Core;

defined( 'ABSPATH' ) || exit;

// phpcs:disable WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- свои таблицы, имена из Schema::table().

/**
 * Список, чтение и создание проектов.
 */
final class Projects {

	public const TITLE_MAX         = 255;
	public const DEFAULT_DIRECTION = 'Общее';
	public const STATUSES          = array( 'deadline', 'in_progress', 'queued', 'paused', 'none', 'done' );
	public const ACTIVE            = array( 'in_progress', 'deadline' );

	/**
	 * Активные проекты, доступные пользователю: по порядку групп, внутри — ручной порядок (DECISIONS № 385).
	 *
	 * @param int      $user_id  Пользователь.
	 * @param int|null $group_id Только эта группа.
	 * @return list<array<string,mixed>>
	 */
	public static function visible( int $user_id, ?int $group_id = null ): array {
		global $wpdb;
		$nodes   = Schema::table( 'nodes' );
		$groups  = Schema::table( 'groups' );
		$members = Schema::table( 'project_members' );

		$where = array( 'p.depth = 0', 'p.is_archived = 0' );
		$args  = array();

		if ( null !== $group_id ) {
			$where[] = 'p.group_id = %d';
			$args[]  = $group_id;
		}
		if ( ! office_can_manage( $user_id ) ) {
			$where[] = "EXISTS (SELECT 1 FROM $members m WHERE m.project_id = p.id AND m.user_id = %d)";
			$args[]  = $user_id;
		}

		$sql = "SELECT p.id, p.title, p.group_id, p.flag, p.color, p.category_id, p.type_id, p.due_on, p.calendar_off, p.show_materials, p.show_payments, p.show_fact, p.show_links, p.show_checklist, p.show_talk, p.show_files, p.activity_at, p.created_at
			FROM $nodes p
			LEFT JOIN $groups g ON g.id = p.group_id
			WHERE " . implode( ' AND ', $where ) . '
			ORDER BY g.position IS NULL, g.position, g.id, p.position, p.id DESC';

		$rows = $args
			? $wpdb->get_results( $wpdb->prepare( $sql, $args ), ARRAY_A ) // phpcs:ignore WordPress.DB.PreparedSQL.NotPrepared
			: $wpdb->get_results( $sql, ARRAY_A ); // phpcs:ignore WordPress.DB.PreparedSQL.NotPrepared

		$rows   = $rows ? $rows : array();
		$counts = self::task_counts( array_map( 'intval', array_column( $rows, 'id' ) ), ! office_can_manage( $user_id ) );
		$unread = Comments::unread_by_project( $user_id );

		return array_map(
			static function ( array $row ) use ( $counts, $unread ) {
				$project           = self::shape( $row, $counts[ (int) $row['id'] ] ?? array() );
				$project['unread'] = $unread[ (int) $row['id'] ] ?? 0;
				return $project;
			},
			$rows
		);
	}

	/**
	 * Один проект без проверки прав.
	 *
	 * @param int $id Проект.
	 * @return array<string,mixed>|null
	 */
	public static function get( int $id ): ?array {
		global $wpdb;
		$nodes = Schema::table( 'nodes' );
		$row   = $wpdb->get_row(
			$wpdb->prepare(
				"SELECT id, title, group_id, flag, color, category_id, type_id, due_on, calendar_off, show_materials, show_payments, show_fact, show_links, show_checklist, show_talk, show_files, activity_at, created_at, is_archived FROM $nodes WHERE id = %d AND depth = 0",
				$id
			),
			ARRAY_A
		);
		if ( ! $row ) {
			return null;
		}
		$counts                = self::task_counts( array( $id ), ! office_can_manage() );
		$project               = self::shape( $row, $counts[ $id ] ?? array() );
		$project['archived']   = (bool) $row['is_archived'];
		$project['directions'] = self::directions( $id, ! office_can_manage() );
		return $project;
	}

	/**
	 * Сколько клиентов имеют доступ к проекту.
	 *
	 * @param int $id Проект.
	 */
	public static function client_count( int $id ): int {
		global $wpdb;
		$table = Schema::table( 'project_members' );
		return (int) $wpdb->get_var( $wpdb->prepare( "SELECT COUNT(*) FROM $table WHERE project_id = %d", $id ) ); // phpcs:ignore WordPress.DB.DirectDatabaseQuery -- своя таблица.
	}

	/**
	 * Создаёт проект и направление «Общее» одной транзакцией.
	 *
	 * @param string $title    Проверенное название.
	 * @param int    $group_id Существующая группа.
	 * @param int    $user_id  Автор.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function create( string $title, int $group_id, int $user_id ) {
		global $wpdb;
		$nodes = Schema::table( 'nodes' );
		$now   = Schema::now();

		$base    = array(
			'status'      => null,
			'flag'        => null,
			'position'    => 1,
			'created_by'  => $user_id,
			'created_at'  => $now,
			'updated_at'  => $now,
			'is_archived' => 0,
		);
		$formats = array( '%s', '%s', '%d', '%d', '%s', '%s', '%d' );

		$id = Db::transaction(
			static function () use ( $wpdb, $nodes, $base, $formats, $group_id, $title, $now ) {
				Db::ok(
					$wpdb->insert(
						$nodes,
						array_replace( $base, array( 'position' => self::top_position( $group_id ) ) ) + array(
							'project_id'  => 0,
							'parent_id'   => null,
							'depth'       => 0,
							'title'       => $title,
							'group_id'    => $group_id,
							'activity_at' => $now,
							// Новый проект получает первую категорию списка (№ 451); список пуст — без категории.
							'category_id' => Categories::first_id(),
						),
						array_merge( $formats, array( '%d', '%s', '%d', '%s', '%d', '%s', '%d' ) )
					)
				);
				$created_id = (int) $wpdb->insert_id;
				Db::ok( $wpdb->update( $nodes, array( 'project_id' => $created_id ), array( 'id' => $created_id ), array( '%d' ), array( '%d' ) ) );
				Db::ok(
					$wpdb->insert(
						$nodes,
						$base + array(
							'project_id' => $created_id,
							'parent_id'  => $created_id,
							'depth'      => 1,
							'title'      => self::DEFAULT_DIRECTION,
							'dir_col'    => 0,
						),
						array_merge( $formats, array( '%d', '%d', '%d', '%s', '%d' ) )
					)
				);
				return $created_id;
			}
		);
		if ( is_wp_error( $id ) ) {
			return $id;
		}

		return self::get( (int) $id ) ?? Rest\Base::db_error();
	}

	/**
	 * Позиция «первым в группе»: на единицу меньше наименьшей среди проектов группы. Для нового проекта, переноса
	 * в другую группу и возврата из архива.
	 *
	 * @param int $group_id Группа.
	 * @param int $except   Проект, который встаёт на место (его позиция не учитывается).
	 */
	public static function top_position( int $group_id, int $except = 0 ): int {
		global $wpdb;
		$nodes = Schema::table( 'nodes' );
		$min   = $wpdb->get_var(
			$wpdb->prepare( "SELECT MIN(position) FROM $nodes WHERE depth = 0 AND group_id = %d AND id <> %d", $group_id, $except )
		);
		return null === $min ? 1 : (int) $min - 1;
	}

	/**
	 * Ручной порядок проектов группы: полный список активных проектов группы в новом порядке.
	 * Порядок правкой не считается: время проекта и активность не меняются.
	 *
	 * @param int   $group_id Группа.
	 * @param int[] $ids      Активные проекты группы в новом порядке.
	 * @return true|\WP_Error
	 */
	public static function reorder( int $group_id, array $ids ) {
		global $wpdb;
		$nodes   = Schema::table( 'nodes' );
		$current = array_map(
			'intval',
			$wpdb->get_col( $wpdb->prepare( "SELECT id FROM $nodes WHERE depth = 0 AND is_archived = 0 AND group_id = %d", $group_id ) )
		);

		$given  = array_map( 'intval', $ids );
		$sorted = $given;
		sort( $sorted );
		sort( $current );
		if ( $sorted !== $current || count( array_unique( $given ) ) !== count( $given ) ) {
			return new \WP_Error( 'office_reorder_mismatch', 'Список проектов устарел. Обнови страницу.', array( 'status' => 409 ) );
		}

		return Db::transaction(
			static function () use ( $wpdb, $nodes, $given ) {
				foreach ( $given as $i => $id ) {
					Db::ok( $wpdb->update( $nodes, array( 'position' => $i + 1 ), array( 'id' => $id ), array( '%d' ), array( '%d' ) ) );
				}
				return true;
			}
		);
	}

	/**
	 * Начальные позиции проектов (схема 13): внутри группы по прежнему порядку, сверху последний изменённый.
	 * Архивные тоже получают место, чтобы порядок был полным.
	 */
	public static function seed_positions(): void {
		global $wpdb;
		$nodes = Schema::table( 'nodes' );
		$rows  = $wpdb->get_results( "SELECT id, group_id FROM $nodes WHERE depth = 0 ORDER BY group_id, activity_at DESC, id DESC", ARRAY_A );
		$next  = array();
		foreach ( $rows ? $rows : array() as $row ) {
			$group          = (int) $row['group_id'];
			$next[ $group ] = ( $next[ $group ] ?? 0 ) + 1;
			$wpdb->update( $nodes, array( 'position' => $next[ $group ] ), array( 'id' => (int) $row['id'] ), array( '%d' ), array( '%d' ) );
		}
	}

	/**
	 * Блоки правой колонки, которые показываются в проекте (ТЗ, 3.1): столбец → ключ ответа.
	 */
	public const BLOCKS = array(
		'materials' => 'show_materials',
		'payments'  => 'show_payments',
		'fact'      => 'show_fact',
		'links'     => 'show_links',
		'checklist' => 'show_checklist',
	);

	/**
	 * Вкладки и разделы проекта, которые включаются в настройках и по умолчанию выключены (шаг К1, DECISIONS № 882):
	 * ключ → столбец. talk — обсуждения задач проекта, files — вкладка «Файлы» проекта.
	 */
	public const TABS = array(
		'talk'  => 'show_talk',
		'files' => 'show_files',
	);

	/**
	 * Признаки включения «Обсуждений» и «Файлов» из строки проекта.
	 *
	 * @param array<string,mixed> $row Строка из базы.
	 * @return array{talk:bool,files:bool}
	 */
	public static function tabs( array $row ): array {
		$out = array();
		foreach ( self::TABS as $key => $column ) {
			$out[ $key ] = (bool) (int) ( $row[ $column ] ?? 0 );
		}
		return $out;
	}

	/**
	 * Включён ли у проекта раздел из TABS. Нет проекта или строки — выключен.
	 *
	 * @param int    $project_id Проект.
	 * @param string $key        talk или files.
	 */
	public static function tab_on( int $project_id, string $key ): bool {
		if ( ! isset( self::TABS[ $key ] ) || $project_id < 1 ) {
			return false;
		}
		global $wpdb;
		$nodes  = Schema::table( 'nodes' );
		$column = self::TABS[ $key ];
		return 1 === (int) $wpdb->get_var( $wpdb->prepare( "SELECT $column FROM $nodes WHERE id = %d AND depth = 0", $project_id ) ); // phpcs:ignore WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- своя таблица, имя столбца из константы.
	}

	/**
	 * Признаки показа блоков из строки проекта.
	 *
	 * @param array<string,mixed> $row Строка из базы.
	 * @return array{materials:bool,payments:bool,fact:bool,links:bool,checklist:bool}
	 */
	public static function blocks( array $row ): array {
		$out = array();
		foreach ( self::BLOCKS as $key => $column ) {
			$out[ $key ] = (bool) (int) ( $row[ $column ] ?? ( 'checklist' === $key ? 1 : 0 ) );
		}
		return $out;
	}

	/**
	 * Схема 22: блоки правой колонки по умолчанию скрыты, но у проекта, где в блоке уже есть данные, блок остаётся на экране
	 * (DECISIONS № 579). Данные: пункты сбора материалов и этапы оплат проекта, фокус-сессии над его задачами и подзадачами,
	 * связи, у которых хотя бы одна сторона в проекте. Архивные строки тоже считаются: вернув их, владелица увидит блок.
	 */
	public static function seed_side_blocks(): void {
		global $wpdb;
		$nodes     = Schema::table( 'nodes' );
		$materials = Schema::table( 'materials' );
		$payments  = Schema::table( 'payments' );
		$focus     = Schema::table( 'focus_sessions' );
		$links     = Schema::table( 'links' );
		// phpcs:disable WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		$wpdb->query( "UPDATE $nodes p SET p.show_materials = 1 WHERE p.depth = 0 AND EXISTS (SELECT 1 FROM $materials m WHERE m.project_id = p.id)" );
		$wpdb->query( "UPDATE $nodes p SET p.show_payments = 1 WHERE p.depth = 0 AND EXISTS (SELECT 1 FROM $payments m WHERE m.project_id = p.id)" );
		$wpdb->query( "UPDATE $nodes p SET p.show_fact = 1 WHERE p.depth = 0 AND EXISTS (SELECT 1 FROM $focus f JOIN $nodes n ON n.id = f.node_id WHERE n.project_id = p.id)" );
		$wpdb->query( "UPDATE $nodes p SET p.show_links = 1 WHERE p.depth = 0 AND EXISTS (SELECT 1 FROM $links l JOIN $nodes n ON n.id IN (l.before_id, l.after_id) WHERE n.project_id = p.id)" );
		// phpcs:enable
	}

	/**
	 * Адрес экрана проекта.
	 *
	 * @param int $id Проект.
	 */
	public static function url( int $id ): string {
		return home_url( '/project/' . $id . '/' );
	}

	/**
	 * Активные направления проекта по порядку.
	 *
	 * @param int  $project_id Проект.
	 * @param bool $for_client Для клиента: без скрытых направлений.
	 * @return list<array{id:int,title:string}>
	 */
	private static function directions( int $project_id, bool $for_client = false ): array {
		global $wpdb;
		$nodes = Schema::table( 'nodes' );
		$open  = $for_client ? ' AND client_hidden = 0' : '';
		$rows  = $wpdb->get_results(
			$wpdb->prepare(
				"SELECT id, title FROM $nodes WHERE project_id = %d AND depth = 1 AND is_archived = 0$open ORDER BY position, id",
				$project_id
			),
			ARRAY_A
		);
		return array_map(
			static fn( array $r ) => array(
				'id'    => (int) $r['id'],
				'title' => (string) $r['title'],
			),
			$rows ? $rows : array()
		);
	}

	/**
	 * Счётчики задач по статусам: задачи (глубина 2), без подзадач и без архивного.
	 *
	 * @param int[] $ids        Проекты.
	 * @param bool  $for_client Счёт для клиента: без скрытых от него задач и направлений.
	 * @return array<int,array<string,int>>
	 */
	private static function task_counts( array $ids, bool $for_client = false ): array {
		if ( ! $ids ) {
			return array();
		}
		global $wpdb;
		$nodes        = Schema::table( 'nodes' );
		$placeholders = implode( ',', array_fill( 0, count( $ids ), '%d' ) );
		$open         = $for_client ? ' AND t.client_hidden = 0 AND d.client_hidden = 0' : '';

		$rows = $wpdb->get_results(
			$wpdb->prepare(
				"SELECT t.project_id, t.status, COUNT(*) AS n
				FROM $nodes t
				JOIN $nodes d ON d.id = t.parent_id
				WHERE t.depth = 2 AND t.is_archived = 0 AND d.is_archived = 0$open
					AND t.project_id IN ($placeholders)
				GROUP BY t.project_id, t.status", // phpcs:ignore WordPress.DB.PreparedSQLPlaceholders.UnfinishedPrepare
				$ids
			),
			ARRAY_A
		);

		$out = array();
		foreach ( $rows ? $rows : array() as $row ) {
			$status                 = in_array( $row['status'], self::STATUSES, true ) ? $row['status'] : 'none';
			$pid                    = (int) $row['project_id'];
			$out[ $pid ][ $status ] = ( $out[ $pid ][ $status ] ?? 0 ) + (int) $row['n'];
		}
		return $out;
	}

	/**
	 * Сколько задач просрочено в проектах: срок раньше сегодняшнего дня, статус не «Готово», не в архиве (подзадачи не считаются, как в task_counts).
	 * Только для команды: клиенту срока не отдаём (№ 414).
	 *
	 * @param int[] $ids Проекты.
	 * @return array<int,int> id проекта => число просроченных (проекты без просрочки не входят).
	 */
	public static function late_counts( array $ids ): array {
		$ids = array_values( array_unique( array_filter( array_map( 'intval', $ids ) ) ) );
		if ( ! $ids || ! office_can_manage() ) {
			return array();
		}
		global $wpdb;
		$nodes = Schema::table( 'nodes' );
		$rows  = $wpdb->get_results(
			$wpdb->prepare(
				"SELECT t.project_id, COUNT(*) AS n
				FROM $nodes t
				JOIN $nodes d ON d.id = t.parent_id
				WHERE t.depth = 2 AND t.is_archived = 0 AND d.is_archived = 0 AND t.due_on IS NOT NULL AND t.due_on < %s
					AND (t.status IS NULL OR t.status <> 'done') AND t.project_id IN (" . Db::ids( $ids ) . ')
				GROUP BY t.project_id',
				Calendar::today()
			),
			ARRAY_A
		);
		$out   = array();
		foreach ( $rows ? $rows : array() as $row ) {
			$out[ (int) $row['project_id'] ] = (int) $row['n'];
		}
		return $out;
	}

	/**
	 * Приводит строку к ответу API.
	 *
	 * @param array<string,mixed> $row    Строка проекта.
	 * @param array<string,int>   $counts Счётчики.
	 * @return array<string,mixed>
	 */
	private static function shape( array $row, array $counts ): array {
		$full = array();
		foreach ( self::STATUSES as $status ) {
			$full[ $status ] = (int) ( $counts[ $status ] ?? 0 );
		}
		$id  = (int) $row['id'];
		$out = array(
			'id'          => $id,
			'title'       => (string) $row['title'],
			'group_id'    => null === $row['group_id'] ? null : (int) $row['group_id'],
			'counts'      => $full,
			'tasks'       => array_sum( $full ),
			'activity_at' => self::iso( $row['activity_at'] ?? null ),
			'created_at'  => self::iso( $row['created_at'] ?? null ),
			'url'         => self::url( $id ),
		);
		// Цвет и метка проекта нужны только команде: клиенту этих полей в ответе нет (решение заказчицы, DECISIONS № 381).
		if ( office_can_manage() ) {
			$out['color'] = in_array( $row['color'] ?? null, self::STATUSES, true ) ? $row['color'] : 'none';
			$out['flag']  = in_array( $row['flag'] ?? null, Nodes::FLAGS, true ) ? $row['flag'] : 'none';
			// Календарь закрыт от клиентов целиком (№ 414, 439).
			$out['due_on']       = empty( $row['due_on'] ) ? null : (string) $row['due_on'];
			$out['category_id']  = null === ( $row['category_id'] ?? null ) ? null : (int) $row['category_id'];
			$out['type_id']      = null === ( $row['type_id'] ?? null ) ? null : (int) $row['type_id'];
			$out['calendar_off'] = (bool) (int) ( $row['calendar_off'] ?? 0 );
			$out['blocks']       = self::blocks( $row );
			$out['tabs']         = self::tabs( $row );
		}
		return $out;
	}

	/**
	 * Число направлений (узлов глубины 1, не в архиве) у каждого проекта. Для списка проектов в окне «Добавить дело» календаря.
	 *
	 * @param int[] $ids Проекты.
	 * @return array<int,int> Проект → число направлений; проекта без направлений в ответе нет.
	 */
	public static function direction_counts( array $ids ): array {
		$ids = array_values( array_filter( array_map( 'intval', $ids ) ) );
		if ( ! $ids ) {
			return array();
		}
		global $wpdb;
		$nodes        = Schema::table( 'nodes' );
		$placeholders = implode( ',', array_fill( 0, count( $ids ), '%d' ) );
		$rows         = $wpdb->get_results(
			$wpdb->prepare(
				"SELECT project_id, COUNT(*) AS n, MAX(title) AS title FROM $nodes WHERE depth = 1 AND is_archived = 0 AND project_id IN ($placeholders) GROUP BY project_id", // phpcs:ignore WordPress.DB.PreparedSQLPlaceholders.UnfinishedPrepare
				$ids
			),
			ARRAY_A
		);
		$out = array();
		foreach ( $rows ? $rows : array() as $row ) {
			// Неявное «Общее» направлением не считается (№ 719).
			$lone                            = 1 === (int) $row['n'] && self::DEFAULT_DIRECTION === $row['title'];
			$out[ (int) $row['project_id'] ] = $lone ? 0 : (int) $row['n'];
		}
		return $out;
	}

	/**
	 * DATETIME в UTC → ISO 8601.
	 *
	 * @param string|null $value Значение из базы.
	 */
	private static function iso( ?string $value ): ?string {
		return $value ? str_replace( ' ', 'T', $value ) . 'Z' : null;
	}
}
