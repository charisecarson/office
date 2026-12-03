<?php
/**
 * Блоки календаря (шаг 9.2; ТЗ, 11.2–11.3).
 *
 * @package Office\Core
 */

namespace Office\Core;

defined( 'ABSPATH' ) || exit;

// phpcs:disable WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared, WordPress.DB.PreparedSQL.NotPrepared -- свои таблицы, имена из Schema::table(), списки id приведены к int, даты проверены Calendar::date().

/**
 * Блок — план владелицы на день: задача, подзадача или дело, дата, необязательные время начала и длительность,
 * правило повтора или «по какой день». Блоки личные: чужой блок отвечает как несуществующий.
 */
final class Blocks {

	public const COLS       = 'id, user_id, node_id, item_id, day, day_end, start_min, duration_min, day_times, repeat_kind, repeat_n, repeat_days, repeat_until, position, is_done, done_at, moved';
	public const FIELDS     = array( 'day', 'day_end', 'start_min', 'duration_min', 'day_times', 'repeat_kind', 'repeat_n', 'repeat_days', 'repeat_until' );
	public const SPAN_MAX   = 366;
	public const TARGET_MAX = 200;

	/**
	 * Типы полей строки.
	 *
	 * @param array<string,mixed> $row Строка из базы.
	 * @return array<string,mixed>
	 */
	public static function cast( array $row ): array {
		foreach ( array( 'id', 'user_id', 'position', 'moved' ) as $key ) {
			$row[ $key ] = (int) $row[ $key ];
		}
		foreach ( array( 'node_id', 'item_id', 'start_min', 'duration_min', 'repeat_n', 'repeat_days' ) as $key ) {
			$row[ $key ] = null === $row[ $key ] ? null : (int) $row[ $key ];
		}
		foreach ( array( 'day_end', 'repeat_kind', 'repeat_until', 'done_at' ) as $key ) {
			$row[ $key ] = empty( $row[ $key ] ) ? null : (string) $row[ $key ];
		}
		$row['day_times'] = self::decode_day_times( $row['day_times'] ?? null );
		$row['is_done']   = (bool) (int) $row['is_done'];
		return $row;
	}

	/**
	 * Разбирает JSON со временем по дням многодневного блока или возвращает null.
	 *
	 * @param mixed $raw Строка JSON из базы или массив.
	 * @return array<string,array{start_min:int,duration_min:?int}>|null
	 */
	public static function decode_day_times( mixed $raw ): ?array {
		if ( null === $raw || '' === $raw ) {
			return null;
		}
		$decoded = is_string( $raw ) ? json_decode( $raw, true ) : $raw;
		if ( ! is_array( $decoded ) || ! $decoded ) {
			return null;
		}
		$out = array();
		foreach ( $decoded as $date => $slot ) {
			if ( ! is_string( $date ) || ! is_array( $slot ) || ! isset( $slot['start_min'] ) ) {
				continue;
			}
			$out[ $date ] = array(
				'start_min'    => (int) $slot['start_min'],
				'duration_min' => null === ( $slot['duration_min'] ?? null ) ? null : (int) $slot['duration_min'],
			);
		}
		return $out ? $out : null;
	}

	/**
	 * Суммарная запланированная длительность блока: у обычного — его duration_min, у многодневного с общим временем —
	 * на каждый день диапазона, у многодневного с временем по дням — сумма длительностей по дням.
	 *
	 * @param array<string,mixed> $row Строка после cast().
	 */
	public static function total_duration( array $row ): int {
		if ( null === $row['day_end'] ) {
			return (int) $row['duration_min'];
		}
		if ( is_array( $row['day_times'] ) ) {
			$sum = 0;
			foreach ( $row['day_times'] as $slot ) {
				$sum += (int) ( $slot['duration_min'] ?? 0 );
			}
			return $sum;
		}
		if ( null === $row['duration_min'] ) {
			return 0;
		}
		$days = max( 1, Calendar::num( $row['day_end'] ) - Calendar::num( $row['day'] ) + 1 );
		return (int) $row['duration_min'] * $days;
	}

	/**
	 * Блок пользователя или null.
	 *
	 * @param int $user_id Пользователь.
	 * @param int $id      Блок.
	 * @return array<string,mixed>|null
	 */
	public static function row( int $user_id, int $id ): ?array {
		global $wpdb;
		$blocks = Schema::table( 'blocks' );
		$row    = $wpdb->get_row( $wpdb->prepare( 'SELECT ' . self::COLS . " FROM $blocks WHERE id = %d AND user_id = %d", $id, $user_id ), ARRAY_A );
		return $row ? self::cast( $row ) : null;
	}

	/**
	 * Блок для ответа API.
	 *
	 * @param array<string,mixed> $row Строка после cast().
	 * @return array<string,mixed>
	 */
	public static function shape( array $row ): array {
		return array(
			'id'           => $row['id'],
			'node_id'      => $row['node_id'],
			'item_id'      => $row['item_id'],
			'day'          => $row['day'],
			'day_end'      => $row['day_end'],
			'start_min'    => $row['start_min'],
			'duration_min' => $row['duration_min'],
			'day_times'    => $row['day_times'],
			'repeat_kind'  => $row['repeat_kind'],
			'repeat_n'     => $row['repeat_n'],
			'repeat_days'  => $row['repeat_days'],
			'repeat_until' => $row['repeat_until'],
			'position'     => $row['position'],
			'done'         => $row['is_done'],
			'done_at'      => Db::iso( $row['done_at'] ),
			'moved'        => $row['moved'],
		);
	}

	/**
	 * Блок в дне календаря: дата этого дня, отметка этого дня, «День N из M» у многодневного и то, к чему он привязан.
	 * У многодневного блока со своим временем по дням start_min и duration_min подставляются именно для этого дня.
	 *
	 * @param array<string,mixed> $row    Строка блока.
	 * @param string              $date   День.
	 * @param string|null         $state  Отметка дня: done, skipped или null.
	 * @param array<string,mixed> $target Задача или дело (Calendar::targets()).
	 * @return array<string,mixed>
	 */
	public static function occurrence( array $row, string $date, ?string $state, array $target ): array {
		$out         = self::shape( $row );
		$out['date'] = $date;
		if ( null !== $row['day_end'] && is_array( $row['day_times'] ) ) {
			$slot                = $row['day_times'][ $date ] ?? null;
			$out['start_min']    = $slot['start_min'] ?? null;
			$out['duration_min'] = $slot['duration_min'] ?? null;
		}
		$out['done']   = 'done' === $state || ( null === $row['repeat_kind'] && $row['is_done'] );
		$out['span']   = null === $row['day_end'] ? null : array(
			'n'  => Calendar::num( $date ) - Calendar::num( $row['day'] ) + 1,
			'of' => Calendar::num( $row['day_end'] ) - Calendar::num( $row['day'] ) + 1,
		);
		$out['target'] = $target;
		return $out;
	}

	/**
	 * Порядок в дне: сначала блоки со временем по времени начала, затем без времени в ручном порядке (ТЗ, 11.3).
	 *
	 * @param array<string,mixed> $a Блок.
	 * @param array<string,mixed> $b Блок.
	 */
	public static function by_day_order( array $a, array $b ): int {
		return array( null === $a['start_min'] ? 1 : 0, (int) $a['start_min'], $a['position'], $a['id'] ) <=> array( null === $b['start_min'] ? 1 : 0, (int) $b['start_min'], $b['position'], $b['id'] );
	}

	/**
	 * Несделанный блок сегодня или позже: у серии — есть повтор не раньше сегодняшнего дня.
	 *
	 * @param array<string,mixed> $row   Строка блока.
	 * @param string              $today Сегодня.
	 */
	public static function is_open( array $row, string $today ): bool {
		if ( null !== $row['repeat_kind'] ) {
			return null !== Calendar::next_on_or_after( $row, $today );
		}
		return ! $row['is_done'] && ( $row['day_end'] ?? $row['day'] ) >= $today;
	}

	/**
	 * Сколько у задач и дел блоков, которые ещё держат их открытыми: серии повтора и блоки без отметки. Ключ — `n` и id
	 * задачи или `i` и id дела.
	 *
	 * @param int   $user_id  Пользователь.
	 * @param int[] $node_ids Задачи.
	 * @param int[] $item_ids Дела.
	 * @return array<string,int>
	 */
	public static function open_counts( int $user_id, array $node_ids, array $item_ids ): array {
		global $wpdb;
		$blocks = Schema::table( 'blocks' );
		$out    = array();
		foreach ( array( 'node_id' => array( 'n', $node_ids ), 'item_id' => array( 'i', $item_ids ) ) as $column => $pair ) {
			$ids = array_values( array_unique( array_filter( array_map( 'intval', $pair[1] ) ) ) );
			if ( ! $ids ) {
				continue;
			}
			$rows = $wpdb->get_results( $wpdb->prepare( "SELECT $column AS target, COUNT(*) AS n FROM $blocks WHERE user_id = %d AND (repeat_kind IS NOT NULL OR is_done = 0) AND $column IN (" . Db::ids( $ids ) . ") GROUP BY $column", $user_id ), ARRAY_A );
			foreach ( $rows ? $rows : array() as $row ) {
				$out[ $pair[0] . (int) $row['target'] ] = (int) $row['n'];
			}
		}
		return $out;
	}

	/**
	 * Отметки повторов: блок => день => состояние.
	 *
	 * @param int[]  $block_ids Блоки.
	 * @param string $from      С какого дня.
	 * @param string $to        По какой день.
	 * @return array<int,array<string,string>>
	 */
	public static function marks( array $block_ids, string $from, string $to ): array {
		if ( ! $block_ids ) {
			return array();
		}
		global $wpdb;
		$marks = Schema::table( 'block_marks' );
		$rows  = $wpdb->get_results( $wpdb->prepare( "SELECT block_id, day, state FROM $marks WHERE day BETWEEN %s AND %s AND block_id IN (" . Db::ids( $block_ids ) . ')', $from, $to ), ARRAY_A );
		$out   = array();
		foreach ( $rows ? $rows : array() as $row ) {
			$out[ (int) $row['block_id'] ][ (string) $row['day'] ] = (string) $row['state'];
		}
		return $out;
	}

	/**
	 * Блоки задачи для её экрана: что стоит в календаре и сколько распределено из оценки. Длительность серии повтора
	 * считается один раз.
	 *
	 * @param int $user_id Пользователь.
	 * @param int $node_id Задача или подзадача.
	 * @return array<string,mixed>
	 */
	public static function for_node( int $user_id, int $node_id ): array {
		global $wpdb;
		$blocks = Schema::table( 'blocks' );
		$today  = Calendar::today();
		$node   = Nodes::row( $node_id );
		$rows   = $wpdb->get_results( $wpdb->prepare( 'SELECT ' . self::COLS . " FROM $blocks WHERE user_id = %d AND node_id = %d ORDER BY day, start_min IS NULL, start_min, id", $user_id, $node_id ), ARRAY_A );
		$list   = array();
		$sum    = 0;
		foreach ( array_map( array( self::class, 'cast' ), $rows ? $rows : array() ) as $row ) {
			$sum         += self::total_duration( $row );
			$item         = self::shape( $row );
			$item['open'] = self::is_open( $row, $today );
			$item['next'] = null !== $row['repeat_kind'] ? self::next_free( $row, $today ) : null;
			$list[]       = $item;
		}
		return array(
			'node_id'      => $node_id,
			'today'        => $today,
			'due_on'       => $node['due_on'] ?? null,
			'estimate_min' => $node['estimate_min'] ?? null,
			'planned_min'  => $sum,
			'blocks'       => $list,
		);
	}

	/**
	 * Какие задачи стоят в календаре: id задачи => число блоков, которые её держат (правило строки «В календаре» экрана
	 * задачи: серия повтора с повторами впереди и блок без отметки), и ближайший день. Один запрос на все задачи.
	 *
	 * @param int $user_id Пользователь.
	 * @return array{today:string,nodes:array<int,array{blocks:int,next:?string}>}
	 */
	public static function planned_nodes( int $user_id ): array {
		global $wpdb;
		$blocks = Schema::table( 'blocks' );
		$today  = Calendar::today();
		$rows   = $wpdb->get_results( $wpdb->prepare( 'SELECT ' . self::COLS . " FROM $blocks WHERE user_id = %d AND node_id IS NOT NULL ORDER BY day, id", $user_id ), ARRAY_A );
		$nodes  = array();
		foreach ( array_map( array( self::class, 'cast' ), $rows ? $rows : array() ) as $row ) {
			$repeat = null !== $row['repeat_kind'];
			$open   = self::is_open( $row, $today );
			if ( ! ( $repeat ? $open : ! $row['is_done'] ) ) {
				continue;
			}
			$next = $repeat ? Calendar::next_on_or_after( $row, $today ) : ( $open ? $row['day'] : null );
			$id   = (int) $row['node_id'];
			if ( ! isset( $nodes[ $id ] ) ) {
				$nodes[ $id ] = array(
					'blocks' => 0,
					'next'   => null,
				);
			}
			++$nodes[ $id ]['blocks'];
			if ( null !== $next && ( null === $nodes[ $id ]['next'] || $next < $nodes[ $id ]['next'] ) ) {
				$nodes[ $id ]['next'] = $next;
			}
		}
		return array(
			'today' => $today,
			'nodes' => $nodes,
		);
	}

	/**
	 * Ближайший повтор серии не раньше даты, у которого нет отметки: не сделан и не убран. С ним экран задачи открывает
	 * окно «Когда», и «Только этот день» относится к нему (шаг 9.2.1). Нет такого среди ближайших 60 повторов — null.
	 *
	 * @param array<string,mixed> $row  Серия.
	 * @param string              $date Дата.
	 */
	private static function next_free( array $row, string $date ): ?string {
		$day = Calendar::next_on_or_after( $row, $date );
		if ( null === $day ) {
			return null;
		}
		global $wpdb;
		$marks = Schema::table( 'block_marks' );
		$taken = array_flip( (array) $wpdb->get_col( $wpdb->prepare( "SELECT day FROM $marks WHERE block_id = %d AND day >= %s", $row['id'], $day ) ) );
		for ( $i = 0; $i < 60 && null !== $day; $i++ ) {
			if ( ! isset( $taken[ $day ] ) ) {
				return $day;
			}
			$day = Calendar::next_on_or_after( $row, Calendar::add( $day, 1 ) );
		}
		return null;
	}

	/**
	 * Новый блок.
	 *
	 * @param int                 $user_id Пользователь.
	 * @param array<string,mixed> $fields  node_id или item_id (ровно одно) и поля блока.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function create( int $user_id, array $fields ) {
		$node_id = (int) ( $fields['node_id'] ?? 0 );
		$item_id = (int) ( $fields['item_id'] ?? 0 );
		if ( ( $node_id > 0 ) === ( $item_id > 0 ) ) {
			return Db::bad( 'office_bad_block', 'Блок ставится на задачу или на дело: нужно ровно одно из двух.' );
		}
		$check = $node_id ? self::check_node( $node_id ) : self::check_item( $user_id, $item_id );
		if ( is_wp_error( $check ) ) {
			return $check;
		}
		$data = self::clean( $fields );
		if ( is_wp_error( $data ) ) {
			return $data;
		}

		global $wpdb;
		$blocks = Schema::table( 'blocks' );
		$column = $node_id ? 'node_id' : 'item_id';
		$target = $node_id ? $node_id : $item_id;
		if ( (int) $wpdb->get_var( $wpdb->prepare( "SELECT COUNT(*) FROM $blocks WHERE user_id = %d AND $column = %d", $user_id, $target ) ) >= self::TARGET_MAX ) {
			return Db::conflict( 'office_too_many', sprintf( 'У одной задачи не больше %d блоков. Убери прошедшие.', self::TARGET_MAX ) );
		}

		$id = self::insert( $user_id, array( $column => $target ) + $data );
		if ( ! $id ) {
			return Rest\Base::db_error();
		}
		return self::shape( self::row( $user_id, $id ) );
	}

	/**
	 * Правка блока. У повтора нужен $scope: `one` — этот повтор пропускается, а на новую дату встаёт отдельный блок;
	 * `series` — меняется правило, прошлые отметки сохраняются. Перенос несделанного блока на более позднюю дату
	 * увеличивает счётчик переносов.
	 *
	 * @param int                 $user_id Пользователь.
	 * @param int                 $id      Блок.
	 * @param array<string,mixed> $fields  Поля из FIELDS: ключ есть — поле меняется.
	 * @param string|null         $scope   one или series.
	 * @param mixed               $date    Дата повтора для `one`.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function update( int $user_id, int $id, array $fields, ?string $scope = null, mixed $date = null ) {
		$row = self::row( $user_id, $id );
		if ( ! $row ) {
			return Rest\Base::not_found( 'Блок не найден. Обнови страницу.' );
		}
		$fields = array_intersect_key( $fields, array_flip( self::FIELDS ) );
		if ( ! $fields ) {
			return Db::bad( 'office_nothing', 'Нечего сохранять.' );
		}
		if ( null !== $row['node_id'] ) {
			$check = self::check_node( $row['node_id'] );
			if ( is_wp_error( $check ) ) {
				return $check;
			}
		}

		global $wpdb;
		$blocks = Schema::table( 'blocks' );
		$marks  = Schema::table( 'block_marks' );

		if ( null !== $row['repeat_kind'] ) {
			if ( 'one' === $scope ) {
				$date = self::occurrence_date( $row, $date );
				if ( is_wp_error( $date ) ) {
					return $date;
				}
				// Отдельный блок наследует время и длительность серии, но не правило повтора.
				$data = self::clean(
					$fields + array(
						'day'          => $date,
						'start_min'    => $row['start_min'],
						'duration_min' => $row['duration_min'],
					)
				);
				if ( is_wp_error( $data ) ) {
					return $data;
				}
				if ( null !== $data['repeat_kind'] ) {
					return Db::bad( 'office_bad_block', 'Один день серии повтором не становится: меняй всю серию.' );
				}
				$new_id = Db::transaction(
					static function () use ( $wpdb, $marks, $row, $date, $data, $user_id ) {
						Db::ok( $wpdb->query( $wpdb->prepare( "REPLACE INTO $marks (block_id, day, state) VALUES (%d, %s, 'skipped')", $row['id'], $date ) ) );
						$target    = null !== $row['node_id'] ? array( 'node_id' => $row['node_id'] ) : array( 'item_id' => $row['item_id'] );
						$insert_id = self::insert( $user_id, $target + $data, $data['day'] > $date ? 1 : 0 );
						Db::ok( $insert_id ? true : false );
						return $insert_id;
					}
				);
				return is_wp_error( $new_id ) ? $new_id : self::shape( self::row( $user_id, (int) $new_id ) );
			}
			if ( 'series' !== $scope ) {
				return Db::bad( 'office_need_scope', 'У повтора нужно выбрать: только этот день или вся серия.' );
			}
		}

		if ( array_key_exists( 'day_end', $fields ) && empty( $fields['day_end'] ) && ! array_key_exists( 'day_times', $fields ) ) {
			$fields['day_times'] = null;
		}
		if ( array_key_exists( 'start_min', $fields ) && null !== $fields['start_min'] && ! array_key_exists( 'day_times', $fields ) ) {
			$fields['day_times'] = null;
		}
		$data = self::clean( $fields + array_intersect_key( $row, array_flip( self::FIELDS ) ) );
		if ( is_wp_error( $data ) ) {
			return $data;
		}
		$was_series = null !== $row['repeat_kind'];
		$is_series  = null !== $data['repeat_kind'];
		$extra      = array( 'updated_at' => Schema::now() );
		if ( ! $was_series && ! $is_series && ! $row['is_done'] && $data['day'] > $row['day'] ) {
			$extra['moved'] = $row['moved'] + 1;
		}

		$result = Db::transaction(
			static function () use ( $wpdb, $blocks, $marks, $row, $data, $extra, $was_series, $is_series ) {
				if ( $was_series !== $is_series ) {
					// Отметка серии живёт в block_marks, отметка обычного блока — в самой строке: при смене вида переносится отметка первого дня.
					if ( $is_series && $row['is_done'] ) {
						Db::ok( $wpdb->query( $wpdb->prepare( "REPLACE INTO $marks (block_id, day, state) VALUES (%d, %s, 'done')", $row['id'], $data['day'] ) ) );
					}
					$done = ! $is_series && 'done' === $wpdb->get_var( $wpdb->prepare( "SELECT state FROM $marks WHERE block_id = %d AND day = %s", $row['id'], $data['day'] ) );
					if ( ! $is_series ) {
						Db::ok( $wpdb->delete( $marks, array( 'block_id' => $row['id'] ), array( '%d' ) ) );
					}
					$extra['is_done'] = $done ? 1 : 0;
					$extra['done_at'] = $done ? Schema::now() : null;
				}
				Db::ok( $wpdb->update( $blocks, $data + $extra, array( 'id' => $row['id'] ) ) );
				return true;
			}
		);
		return is_wp_error( $result ) ? $result : self::shape( self::row( $user_id, $id ) );
	}

	/**
	 * Убирает блок из календаря. У повтора `one` пропускает один день серии, `series` убирает серию целиком.
	 *
	 * @param int         $user_id Пользователь.
	 * @param int         $id      Блок.
	 * @param string|null $scope   one или series (только у повтора).
	 * @param mixed       $date    Дата повтора для `one`.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function delete( int $user_id, int $id, ?string $scope = null, mixed $date = null ) {
		$row = self::row( $user_id, $id );
		if ( ! $row ) {
			return Rest\Base::not_found( 'Блок не найден. Обнови страницу.' );
		}
		global $wpdb;
		$marks = Schema::table( 'block_marks' );

		if ( null !== $row['repeat_kind'] && 'series' !== $scope ) {
			if ( 'one' !== $scope ) {
				return Db::bad( 'office_need_scope', 'У повтора нужно выбрать: только этот день или вся серия.' );
			}
			$date = self::occurrence_date( $row, $date );
			if ( is_wp_error( $date ) ) {
				return $date;
			}
			if ( false === $wpdb->query( $wpdb->prepare( "REPLACE INTO $marks (block_id, day, state) VALUES (%d, %s, 'skipped')", $id, $date ) ) ) {
				return Rest\Base::db_error();
			}
			return array(
				'deleted' => false,
				'skipped' => $date,
				'id'      => $id,
			);
		}

		$result = Db::transaction(
			static function () use ( $id ) {
				self::delete_ids( array( $id ) );
				return true;
			}
		);
		return is_wp_error( $result ) ? $result : array(
			'deleted' => true,
			'id'      => $id,
		);
	}

	/**
	 * Отметка блока. У повтора отмечается один день (`$date`). `$finish`: true — задача получает «Готово» (дело
	 * закрывается), false — отмечается только блок, null — решает правило: единственный несделанный блок без повтора
	 * закрывает задачу (ТЗ, 11.3). Снятие отметки статус не меняет.
	 *
	 * @param int       $user_id Пользователь.
	 * @param int       $id      Блок.
	 * @param mixed     $date    Дата повтора.
	 * @param bool      $done    Поставить или снять отметку.
	 * @param bool|null $finish  «Задача готова».
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function mark( int $user_id, int $id, mixed $date, bool $done = true, ?bool $finish = null ) {
		$row = self::row( $user_id, $id );
		if ( ! $row ) {
			return Rest\Base::not_found( 'Блок не найден. Обнови страницу.' );
		}
		global $wpdb;
		$blocks = Schema::table( 'blocks' );
		$marks  = Schema::table( 'block_marks' );
		$today  = Calendar::today();
		$column = null !== $row['node_id'] ? 'node_id' : 'item_id';
		$target = (int) $row[ $column ];

		if ( null !== $row['repeat_kind'] ) {
			$date = self::occurrence_date( $row, $date );
			if ( is_wp_error( $date ) ) {
				return $date;
			}
			$ok = $done
				? $wpdb->query( $wpdb->prepare( "REPLACE INTO $marks (block_id, day, state) VALUES (%d, %s, 'done')", $id, $date ) )
				: $wpdb->query( $wpdb->prepare( "DELETE FROM $marks WHERE block_id = %d AND day = %s AND state = 'done'", $id, $date ) );
			$finish = true === $finish;
		} else {
			if ( null === $finish && $done ) {
				// Этот блок — единственный несделанный у задачи, серий повтора у неё нет: галочка закрывает задачу.
				$open = 0;
				$rows = $wpdb->get_results( $wpdb->prepare( 'SELECT ' . self::COLS . " FROM $blocks WHERE user_id = %d AND $column = %d", $user_id, $target ), ARRAY_A );
				foreach ( array_map( array( self::class, 'cast' ), $rows ? $rows : array() ) as $other ) {
					$open += null !== $other['repeat_kind'] || ! $other['is_done'] ? 1 : 0;
				}
				$finish = 1 === $open && ! $row['is_done'];
			}
			$ok = $wpdb->update(
				$blocks,
				array(
					'is_done' => $done ? 1 : 0,
					'done_at' => $done ? Schema::now() : null,
				),
				array( 'id' => $id )
			);
		}
		if ( false === $ok ) {
			return Rest\Base::db_error();
		}

		$finished = false;
		if ( $done && $finish ) {
			$closed = 'node_id' === $column ? self::finish_node( $target ) : Plan::update( $user_id, $target, array( 'done' => true ) );
			if ( is_wp_error( $closed ) ) {
				return $closed;
			}
			$finished = true;
		}
		$fresh = self::row( $user_id, $id );
		return array(
			'block'    => $fresh ? self::shape( $fresh ) : null,
			'date'     => null !== $row['repeat_kind'] ? $date : $row['day'],
			'done'     => $done,
			'finished' => $finished,
			'today'    => $today,
		);
	}

	/**
	 * Ручной порядок блоков без времени в дне: приходит список блоков этого дня в новом порядке.
	 *
	 * @param int   $user_id Пользователь.
	 * @param mixed $day     День.
	 * @param int[] $ids     Блоки без времени в новом порядке.
	 * @return array{ids:list<int>}|\WP_Error
	 */
	public static function reorder( int $user_id, mixed $day, array $ids ) {
		$day   = Calendar::date( $day );
		$given = array_values( array_map( 'intval', $ids ) );
		if ( null === $day || ! $given || count( $given ) > self::TARGET_MAX || count( array_unique( $given ) ) !== count( $given ) ) {
			return Db::bad( 'office_bad_block', 'Порядок: день и список блоков без повторов.' );
		}
		global $wpdb;
		$blocks = Schema::table( 'blocks' );
		return Db::transaction(
			static function () use ( $wpdb, $blocks, $user_id, $day, $given ) {
				$rows = $wpdb->get_results( $wpdb->prepare( 'SELECT ' . self::COLS . " FROM $blocks WHERE user_id = %d AND start_min IS NULL AND id IN (" . Db::ids( $given ) . ') FOR UPDATE', $user_id ), ARRAY_A );
				$rows = array_filter(
					array_map( array( self::class, 'cast' ), $rows ? $rows : array() ),
					static fn( $r ) => Calendar::occurrences( $r, $day, $day ) && null === ( $r['day_times'][ $day ]['start_min'] ?? $r['start_min'] )
				);
				if ( count( $rows ) !== count( $given ) ) {
					return Db::conflict( 'office_stale', 'День изменился. Обнови страницу.' );
				}
				foreach ( $given as $i => $id ) {
					Db::ok( $wpdb->update( $blocks, array( 'position' => $i + 1 ), array( 'id' => $id ), array( '%d' ), array( '%d' ) ) );
				}
				return array( 'ids' => $given );
			}
		);
	}

	/**
	 * «Готово» у задачи или закрытое дело: несделанные блоки до сегодняшнего дня включительно отмечаются, будущие
	 * убираются, серия повтора заканчивается сегодняшним днём (её последний повтор без отметки отмечается). Блоки всех
	 * пользователей. Возврат из «Готово» ничего не восстанавливает (ТЗ, 11.3).
	 *
	 * @param string $kind node или item.
	 * @param int    $id   Задача или дело.
	 */
	public static function close_target( string $kind, int $id ): void {
		global $wpdb;
		$blocks = Schema::table( 'blocks' );
		$marks  = Schema::table( 'block_marks' );
		$column = 'item' === $kind ? 'item_id' : 'node_id';
		$today  = Calendar::today();
		$now    = Schema::now();
		$rows   = $wpdb->get_results( $wpdb->prepare( 'SELECT ' . self::COLS . " FROM $blocks WHERE $column = %d", $id ), ARRAY_A );
		$rows   = array_map( array( self::class, 'cast' ), $rows ? $rows : array() );
		if ( ! $rows ) {
			return;
		}
		Db::transaction(
			static function () use ( $wpdb, $blocks, $marks, $rows, $today, $now ) {
				$drop = array();
				foreach ( $rows as $row ) {
					if ( $row['day'] > $today ) {
						if ( null !== $row['repeat_kind'] || ! $row['is_done'] ) {
							$drop[] = $row['id'];
						}
					} elseif ( null === $row['repeat_kind'] ) {
						if ( ! $row['is_done'] ) {
							Db::ok(
								$wpdb->update(
									$blocks,
									array(
										'is_done' => 1,
										'done_at' => $now,
									),
									array( 'id' => $row['id'] )
								)
							);
						}
					} else {
						$last = Calendar::last_on_or_before( $row, $today );
						if ( null !== $last ) {
							Db::ok( $wpdb->query( $wpdb->prepare( "INSERT IGNORE INTO $marks (block_id, day, state) VALUES (%d, %s, 'done')", $row['id'], $last ) ) );
						}
						if ( null === $row['repeat_until'] || $row['repeat_until'] > $today ) {
							Db::ok( $wpdb->update( $blocks, array( 'repeat_until' => $today ), array( 'id' => $row['id'] ) ) );
						}
					}
				}
				self::delete_ids( $drop );
				return true;
			}
		);
	}

	/**
	 * Каскад: блоки и отметки удалённых задач или дел. Вызывается внутри транзакции удаления.
	 *
	 * @param string $column node_id или item_id.
	 * @param int[]  $ids    Узлы или дела.
	 * @throws Db_Failure Если запрос не выполнился.
	 */
	public static function delete_for( string $column, array $ids ): void {
		if ( ! $ids ) {
			return;
		}
		global $wpdb;
		$blocks = Schema::table( 'blocks' );
		$column = 'item_id' === $column ? 'item_id' : 'node_id';
		self::delete_ids( array_map( 'intval', (array) $wpdb->get_col( "SELECT id FROM $blocks WHERE $column IN (" . Db::ids( $ids ) . ')' ) ) );
	}

	/**
	 * Удаляет блоки с их отметками. Внутри транзакции.
	 *
	 * @param int[] $ids Блоки.
	 * @throws Db_Failure Если запрос не выполнился.
	 */
	private static function delete_ids( array $ids ): void {
		if ( ! $ids ) {
			return;
		}
		global $wpdb;
		$list = Db::ids( $ids );
		Db::ok( $wpdb->query( 'DELETE FROM ' . Schema::table( 'block_marks' ) . " WHERE block_id IN ($list)" ) );
		Db::ok( $wpdb->query( 'DELETE FROM ' . Schema::table( 'blocks' ) . " WHERE id IN ($list)" ) );
	}

	/**
	 * Вставляет блок в конец дня (среди блоков без времени). Возвращает id или 0.
	 *
	 * @param int                 $user_id Пользователь.
	 * @param array<string,mixed> $data    Столбцы: цель и поля после clean().
	 * @param int                 $moved   Начальное число переносов.
	 */
	private static function insert( int $user_id, array $data, int $moved = 0 ): int {
		global $wpdb;
		$blocks   = Schema::table( 'blocks' );
		$now      = Schema::now();
		$position = 1 + (int) $wpdb->get_var( $wpdb->prepare( "SELECT COALESCE(MAX(position), 0) FROM $blocks WHERE user_id = %d AND day = %s", $user_id, $data['day'] ) );
		$ok       = $wpdb->insert(
			$blocks,
			$data + array(
				'user_id'    => $user_id,
				'position'   => $position,
				'moved'      => $moved,
				'created_at' => $now,
				'updated_at' => $now,
			)
		);
		return $ok ? (int) $wpdb->insert_id : 0;
	}

	/**
	 * Задача получает «Готово»; уже готовая остаётся как есть.
	 *
	 * @param int $node_id Задача.
	 * @return true|\WP_Error
	 */
	private static function finish_node( int $node_id ) {
		$node = Nodes::row( $node_id );
		if ( ! $node ) {
			return Rest\Base::not_found( 'Задача не найдена. Обнови страницу.' );
		}
		if ( 'done' === $node['status'] ) {
			return true;
		}
		$result = Nodes::update( $node_id, array( 'status' => 'done' ) );
		return is_wp_error( $result ) ? $result : true;
	}

	/**
	 * Задача или подзадача, на которую можно ставить блок: существует и не в архиве.
	 *
	 * @param int $node_id Узел.
	 * @return true|\WP_Error
	 */
	private static function check_node( int $node_id ) {
		$node = Nodes::row( $node_id );
		if ( ! $node ) {
			return Rest\Base::not_found( 'Задача не найдена. Обнови страницу.' );
		}
		if ( $node['depth'] < 2 ) {
			return Db::bad( 'office_bad_block', 'В календарь ставятся задачи и подзадачи, не проекты и не направления.' );
		}
		if ( Nodes::is_hidden( $node ) ) {
			return Db::conflict( 'office_archived', 'Задача в архиве. Сначала верни её.' );
		}
		return true;
	}

	/**
	 * Дело пользователя.
	 *
	 * @param int $user_id Пользователь.
	 * @param int $item_id Дело.
	 * @return true|\WP_Error
	 */
	private static function check_item( int $user_id, int $item_id ) {
		global $wpdb;
		$items = Schema::table( 'plan_items' );
		if ( ! $wpdb->get_var( $wpdb->prepare( "SELECT id FROM $items WHERE id = %d AND user_id = %d AND node_id IS NULL", $item_id, $user_id ) ) ) {
			return Rest\Base::not_found( 'Дело не найдено. Обнови страницу.' );
		}
		return true;
	}

	/**
	 * Дата повтора: проверенная и действительно стоящая в серии.
	 *
	 * @param array<string,mixed> $row  Серия.
	 * @param mixed               $date Дата от клиента.
	 * @return string|\WP_Error
	 */
	private static function occurrence_date( array $row, mixed $date ) {
		$date = Calendar::date( $date );
		if ( null === $date || ! Calendar::occurrences( $row, $date, $date ) ) {
			return Db::bad( 'office_bad_date', 'У повтора нужна дата дня, в который он стоит.' );
		}
		return $date;
	}

	/**
	 * Проверяет поля блока целиком и возвращает столбцы. Многодневный блок не повторяется и длительности не имеет.
	 *
	 * @param array<string,mixed> $in Поля: day и необязательные day_end, start_min, duration_min, repeat_*.
	 * @return array<string,mixed>|\WP_Error
	 */
	private static function clean( array $in ) {
		$bad = static fn( string $message ) => Db::bad( 'office_bad_block', $message );
		$day = Calendar::date( $in['day'] ?? null );
		if ( null === $day ) {
			return $bad( 'День: нужна дата.' );
		}

		$end = $in['day_end'] ?? null;
		if ( null !== $end && '' !== $end ) {
			$end = Calendar::date( $end );
			if ( null === $end || $end <= $day || Calendar::num( $end ) - Calendar::num( $day ) > self::SPAN_MAX ) {
				return $bad( sprintf( '«По какой день»: дата позже дня начала, не дальше %d дней.', self::SPAN_MAX ) );
			}
		} else {
			$end = null;
		}

		$int = static function ( mixed $value, int $min, int $max ) {
			if ( null === $value || '' === $value ) {
				return null;
			}
			return is_numeric( $value ) && (int) $value == $value && (int) $value >= $min && (int) $value <= $max ? (int) $value : false; // phpcs:ignore Universal.Operators.StrictComparisons.LooseEqual -- «5» и 5 равны, «5.5» — нет.
		};

		$start = $int( $in['start_min'] ?? null, 0, 1439 );
		if ( false === $start ) {
			return $bad( 'Время начала: от 00:00 до 23:59.' );
		}
		$duration = $int( $in['duration_min'] ?? null, 5, 1440 );
		if ( false === $duration ) {
			return $bad( 'Длительность: от 5 минут до 24 часов.' );
		}

		$kind = $in['repeat_kind'] ?? null;
		$kind = '' === $kind ? null : $kind;
		if ( null !== $kind && ! in_array( $kind, Calendar::KINDS, true ) ) {
			return $bad( 'Неизвестный вид повтора.' );
		}
		if ( null !== $end && null !== $kind ) {
			return $bad( 'Многодневный блок не повторяется.' );
		}

		$day_times = null;
		$raw_dt    = $in['day_times'] ?? null;
		if ( null !== $raw_dt && '' !== $raw_dt ) {
			if ( null === $end ) {
				return $bad( 'Время по дням доступно только для блока на несколько дней.' );
			}
			if ( ! is_array( $raw_dt ) ) {
				return $bad( 'Время по дням: нужен объект с датами.' );
			}
			if ( count( $raw_dt ) > self::SPAN_MAX + 1 ) {
				return $bad( sprintf( 'Время по дням: не больше %d дней.', self::SPAN_MAX + 1 ) );
			}
			$clean_dt = array();
			foreach ( $raw_dt as $dt_key => $slot ) {
				$dt_date = is_string( $dt_key ) ? Calendar::date( $dt_key ) : null;
				if ( null === $dt_date || $dt_date < $day || $dt_date > $end ) {
					return $bad( 'Время по дням: даты должны быть в пределах диапазона блока.' );
				}
				if ( null === $slot ) {
					continue;
				}
				if ( ! is_array( $slot ) || array_diff_key( $slot, array( 'start_min' => 1, 'duration_min' => 1 ) ) ) {
					return $bad( 'Время по дням: для дня допускаются только start_min и duration_min.' );
				}
				$s = $int( $slot['start_min'] ?? null, 0, 1439 );
				if ( false === $s || null === $s ) {
					return $bad( 'Время по дням: время начала от 00:00 до 23:59.' );
				}
				$d = $int( $slot['duration_min'] ?? null, 5, 1440 );
				if ( false === $d ) {
					return $bad( 'Длительность: от 5 минут до 24 часов.' );
				}
				if ( null !== $d && $s + $d > 1440 ) {
					return $bad( 'Время по дням: конец дня не позже 24:00.' );
				}
				$clean_dt[ $dt_date ] = array(
					'start_min'    => $s,
					'duration_min' => $d,
				);
			}
			if ( $clean_dt ) {
				ksort( $clean_dt );
				$day_times = wp_json_encode( $clean_dt );
				$start     = null;
				$duration  = null;
			}
		}

		if ( null !== $end && null === $day_times ) {
			if ( null === $start && null !== $duration ) {
				return $bad( 'У многодневного блока длительность задаётся вместе со временем начала.' );
			}
			if ( null !== $start && null !== $duration && $start + $duration > 1440 ) {
				return $bad( 'Время блока: конец не позже 24:00.' );
			}
		}

		$n     = null;
		$mask  = null;
		$until = null;
		if ( null !== $kind ) {
			if ( in_array( $kind, array( 'days', 'weeks' ), true ) ) {
				$n = $int( $in['repeat_n'] ?? 1, 1, 365 );
				if ( false === $n || null === $n ) {
					return $bad( 'Интервал повтора: от 1 до 365.' );
				}
			}
			if ( 'weekdays' === $kind ) {
				$mask = $int( $in['repeat_days'] ?? null, 1, 127 );
				if ( false === $mask || null === $mask ) {
					return $bad( 'Выбери хотя бы один день недели.' );
				}
			}
			$until = $in['repeat_until'] ?? null;
			if ( null !== $until && '' !== $until ) {
				$until = Calendar::date( $until );
				if ( null === $until || $until < $day ) {
					return $bad( '«Повторять до»: дата не раньше дня начала.' );
				}
			} else {
				$until = null;
			}
		}

		return array(
			'day'          => $day,
			'day_end'      => $end,
			'start_min'    => $start,
			'duration_min' => $duration,
			'day_times'    => $day_times,
			'repeat_kind'  => $kind,
			'repeat_n'     => $n,
			'repeat_days'  => $mask,
			'repeat_until' => $until,
		);
	}
}
