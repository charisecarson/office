<?php
/**
 * Раскладка результата мастера по дням (шаг «Мастер, часть 2»): предпросмотр без записи и создание блоков.
 *
 * @package Office\Core
 */

namespace Office\Core;

defined( 'ABSPATH' ) || exit;

// phpcs:disable WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared, WordPress.DB.PreparedSQL.NotPrepared -- свои таблицы, имена из Schema::table(), списки id приведены к int.

/**
 * Предложение строится по строкам мастера в его порядке: задача или дело встаёт в первый рабочий день, где хватает
 * свободного времени (лимит дня минус резерв минус загрузка по объединению интервалов), не позже срока, если успевает.
 * Задача длиннее лимита дня делится по дням. Уже стоящие блоки не двигаются. Пока владелица не нажала «Разложить»,
 * ничего не пишется; apply перепроверяет всё присланное и не ставит задачу, у которой уже есть будущий блок.
 */
final class Plan_Layout {

	public const HORIZON   = 56;
	public const START_MAX = 366;
	public const APPLY_MAX = 200;
	public const CHUNK_MIN = 15;
	public const BODY_MAX  = 65536;

	/**
	 * Чистый расчёт раскладки (без WordPress и базы).
	 *
	 * @param array<string,mixed> $in start, days, limits (7 чисел с понедельника), reserve, load (день => пары
	 *                                [начало|null, длительность|null] уже стоящих блоков), entries (строки в порядке
	 *                                мастера: key, kind, id, title, project, rank, sector, due_on, estimate, planned,
	 *                                future — ближайший день уже стоящего будущего блока или null, after — ключи
	 *                                предшественников в раскладке, wait_day — не раньше этого дня, waits — названия
	 *                                несделанных предшественников без блоков).
	 * @return array{blocks:list<array<string,mixed>>,unfit:list<array<string,mixed>>,placed:list<array<string,mixed>>}
	 */
	public static function compute( array $in ): array {
		$start   = (string) $in['start'];
		$count   = max( 1, (int) ( $in['days'] ?? self::HORIZON ) );
		$end     = Calendar::add( $start, $count - 1 );
		$limits  = array_values( (array) $in['limits'] );
		$reserve = max( 0, (int) ( $in['reserve'] ?? 0 ) );

		$cap  = array();
		$used = array();
		for ( $i = 0; $i < $count; $i++ ) {
			$day          = Calendar::add( $start, $i );
			$limit        = max( 0, (int) ( $limits[ Calendar::weekday( $day ) ] ?? 0 ) );
			$cap[ $day ]  = $limit > 0 ? max( $limit - min( $reserve, $limit ), 0 ) : -1;
			$used[ $day ] = Calendar::load_minutes( (array) ( $in['load'][ $day ] ?? array() ) );
		}
		$max_cap = max( 0, ...array_values( $cap ) );
		$free    = static function ( string $day ) use ( $cap, &$used ): int {
			return $cap[ $day ] < 0 ? 0 : $cap[ $day ] - $used[ $day ];
		};

		$out     = array(
			'blocks' => array(),
			'unfit'  => array(),
			'placed' => array(),
		);
		$entries = array();
		foreach ( array_values( (array) $in['entries'] ) as $pos => $e ) {
			$e['pos'] = $pos;
			$need     = null === $e['estimate'] ? null : max( 0, (int) $e['estimate'] - (int) ( $e['planned'] ?? 0 ) );
			if ( null !== $e['future'] ) {
				$out['placed'][] = self::brief( $e ) + array(
					'day'    => $e['future'],
					'reason' => 'future',
				);
				continue;
			}
			if ( null !== $need && $need <= 0 ) {
				$out['placed'][] = self::brief( $e ) + array(
					'day'    => null,
					'reason' => 'spent',
				);
				continue;
			}
			$e['need']             = null === $need ? null : max( 5, $need );
			$entries[ $e['key'] ] = $e;
		}

		// Порядок: строки мастера, внутри строки — срок (без срока в конце), затем оценка (меньшая раньше, без оценки в конце).
		uasort(
			$entries,
			static fn( $a, $b ) => array( $a['rank'], null === $a['due_on'] ? 1 : 0, (string) $a['due_on'], null === $a['need'] ? 1 : 0, (int) $a['need'], $a['pos'] )
				<=> array( $b['rank'], null === $b['due_on'] ? 1 : 0, (string) $b['due_on'], null === $b['need'] ? 1 : 0, (int) $b['need'], $b['pos'] )
		);

		$last = array();
		$fail = array();
		$left = $entries;
		while ( $left ) {
			// Первая по порядку строка; если её предшественники ещё не разложены, сначала они (берут её место в очереди).
			$key = array_key_first( $left );
			for ( $guard = 0; $guard < count( $entries ); $guard++ ) {
				$wait = array_flip( (array) $left[ $key ]['after'] );
				$pred = null;
				foreach ( $left as $k => $unused ) {
					if ( isset( $wait[ $k ] ) ) {
						$pred = $k;
						break;
					}
				}
				if ( null === $pred ) {
					break;
				}
				$key = $pred;
			}
			$e = $left[ $key ];
			unset( $left[ $key ] );

			$blocked = array_values( array_intersect( (array) $e['after'], array_keys( $fail ) ) );
			if ( $blocked ) {
				$fail[ $key ]   = true;
				$out['unfit'][] = self::brief( $e ) + array(
					'reason' => 'after',
					'other'  => $entries[ $blocked[0] ]['title'],
				);
				continue;
			}
			$from = max( $start, (string) ( $e['wait_day'] ?? '' ) );
			foreach ( (array) $e['after'] as $k ) {
				if ( isset( $last[ $k ] ) && $last[ $k ] > $from ) {
					$from = $last[ $k ];
				}
			}
			$parts = $from > $end ? null : self::place( $e, $from, $end, $cap, $free, $max_cap );
			if ( null === $parts ) {
				$fail[ $key ]   = true;
				$out['unfit'][] = self::brief( $e ) + array(
					'reason' => $max_cap > 0 ? 'room' : 'no_days',
					'other'  => null,
				);
				continue;
			}
			$n = count( $parts );
			foreach ( $parts as $i => $part ) {
				if ( null !== $part[1] ) {
					$used[ $part[0] ] += $part[1];
				}
				$notes = array();
				if ( null !== $e['due_on'] && $part[0] > $e['due_on'] ) {
					$notes[] = 'late';
				}
				if ( null === $e['need'] ) {
					$notes[] = 'no_estimate';
				}
				$out['blocks'][] = self::brief( $e ) + array(
					'day'          => $part[0],
					'duration_min' => $part[1],
					'part'         => $i + 1,
					'parts'        => $n,
					'notes'        => $notes,
					'waits'        => array_values( (array) ( $e['waits'] ?? array() ) ),
					'on'           => 'drop' !== $e['sector'],
				);
			}
			$last[ $key ] = $parts[ $n - 1 ][0];
		}
		return $out;
	}

	/**
	 * Дни и длительности одной строки или null, если до конца горизонта не помещается.
	 *
	 * @param array<string,mixed> $e       Строка.
	 * @param string              $from    Не раньше дня.
	 * @param string              $end     Последний день горизонта.
	 * @param array<string,int>   $cap     Ёмкость дня (-1 — выходной).
	 * @param callable            $free    Свободно в дне.
	 * @param int                 $max_cap Самая большая ёмкость рабочего дня.
	 * @return list<array{0:string,1:int|null}>|null
	 */
	private static function place( array $e, string $from, string $end, array $cap, callable $free, int $max_cap ): ?array {
		$days = array_values( array_filter( array_keys( $cap ), static fn( $d ) => $d >= $from && $d <= $end && $cap[ $d ] > 0 ) );
		if ( ! $days ) {
			return null;
		}
		$need = $e['need'];
		$due  = $e['due_on'];
		if ( null === $need ) {
			// Без оценки: блок без длительности в первый рабочий день со свободным временем, иначе в первый рабочий.
			foreach ( $days as $d ) {
				if ( $free( $d ) > 0 ) {
					return array( array( $d, null ) );
				}
			}
			return array( array( $days[0], null ) );
		}
		if ( $need <= $max_cap ) {
			// Целиком в один день: сначала не позже срока, потом как можно раньше после него.
			foreach ( $days as $d ) {
				if ( $free( $d ) >= $need && ( null === $due || $d <= $due ) ) {
					return array( array( $d, $need ) );
				}
			}
			foreach ( $days as $d ) {
				if ( $free( $d ) >= $need ) {
					return array( array( $d, $need ) );
				}
			}
			return null;
		}
		// Длиннее лимита дня: по частям в идущие подряд рабочие дни со свободным временем, части кратны 5 минутам.
		$parts = array();
		$left  = $need;
		foreach ( $days as $d ) {
			$take = min( $left, intdiv( max( 0, $free( $d ) ), 5 ) * 5 );
			if ( $take < min( self::CHUNK_MIN, $left ) ) {
				continue;
			}
			$parts[] = array( $d, $take );
			$left   -= $take;
			if ( $left <= 0 ) {
				return $parts;
			}
		}
		return null;
	}

	/**
	 * Общие поля строки предложения.
	 *
	 * @param array<string,mixed> $e Строка.
	 * @return array<string,mixed>
	 */
	private static function brief( array $e ): array {
		return array(
			'key'     => $e['key'],
			'kind'    => $e['kind'],
			'id'      => $e['id'],
			'title'   => $e['title'],
			'project' => $e['project'],
			'sector'  => $e['sector'],
			'due_on'  => $e['due_on'],
		);
	}

	/**
	 * POST /plan/layout: предложение по сохранённому результату мастера. Ничего не пишет.
	 *
	 * @param int   $user_id Пользователь.
	 * @param mixed $start   Первый день (по умолчанию сегодня).
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function preview( int $user_id, mixed $start ) {
		$today = Calendar::today();
		$start = null === $start || '' === $start ? $today : Calendar::date( $start );
		if ( null === $start || $start < $today || Calendar::num( $start ) - Calendar::num( $today ) > self::START_MAX ) {
			return Db::bad( 'office_bad_date', sprintf( 'Начало раскладки: дата от сегодня и не дальше %d дней.', self::START_MAX ) );
		}
		$end      = Calendar::add( $start, self::HORIZON - 1 );
		$settings = Settings::calendar();
		$entries  = self::entries( $user_id, $today );

		$range = Calendar::range( $user_id, $start, $end );
		if ( is_wp_error( $range ) ) {
			return $range;
		}
		$load = array();
		$days = array();
		foreach ( $range['days'] as $day ) {
			$slots = array();
			foreach ( $day['blocks'] as $b ) {
				if ( ( null === $b['day_end'] || null !== $b['start_min'] ) && null !== $b['duration_min'] ) {
					$slots[] = array( $b['start_min'], $b['duration_min'] );
				}
			}
			$load[ $day['date'] ] = $slots;
			$days[]               = array(
				'date'        => $day['date'],
				'limit_min'   => $day['limit_min'],
				'reserve_min' => $day['reserve_min'],
				'load_min'    => $day['load_min'],
				'slots'       => $slots,
			);
		}
		$result = self::compute(
			array(
				'start'   => $start,
				'days'    => self::HORIZON,
				'limits'  => $settings['limits_min'],
				'reserve' => $settings['reserve_min'],
				'load'    => $load,
				'entries' => $entries,
			)
		);
		return array(
			'today' => $today,
			'start' => $start,
			'end'   => $end,
			'total' => count( $entries ),
			'days'  => $days,
		) + $result;
	}

	/**
	 * Строки раскладки из сохранённого разбора: дела и выбранные задачи проектов в порядке мастера, с тем, что уже
	 * распределено, ближайшим будущим блоком и связями «сначала это, потом то».
	 *
	 * @param int    $user_id Пользователь.
	 * @param string $today   Сегодня.
	 * @return list<array<string,mixed>>
	 */
	private static function entries( int $user_id, string $today ): array {
		$state = Plan_Sort::state( $user_id );
		$by    = array_column( $state['projects'], null, 'id' );
		$out   = array();
		foreach ( $state['rows'] as $rank => $row ) {
			if ( 'item' === $row['kind'] ) {
				$out[] = array(
					'key'      => 'i' . $row['id'],
					'kind'     => 'item',
					'id'       => $row['id'],
					'title'    => $row['title'],
					'project'  => null,
					'rank'     => $rank,
					'sector'   => $row['sector'],
					'due_on'   => $row['due_on'],
					'estimate' => $row['estimate_min'],
				);
				continue;
			}
			$project = $by[ $row['node'] ];
			$tasks   = array_column( $project['tasks'], null, 'id' );
			foreach ( $row['tasks'] as $id ) {
				$t     = $tasks[ $id ];
				$due   = array_filter( array( $t['due_on'], $project['due_on'] ) );
				$out[] = array(
					'key'      => 'n' . $id,
					'kind'     => 'node',
					'id'       => $id,
					'title'    => $t['title'],
					'project'  => $project['title'],
					'rank'     => $rank,
					'sector'   => $row['sector'],
					'due_on'   => $due ? min( $due ) : null,
					'estimate' => $t['estimate_min'],
				);
			}
		}
		if ( ! $out ) {
			return array();
		}

		global $wpdb;
		$nodes  = array_column( array_filter( $out, static fn( $e ) => 'node' === $e['kind'] ), 'id' );
		$items  = array_column( array_filter( $out, static fn( $e ) => 'item' === $e['kind'] ), 'id' );
		$info   = self::blocks_info( $user_id, $nodes, $items, $today );

		// Связи: предшественник в раскладке — ключ; вне раскладки — его будущий блок или название, если он не сделан и не стоит.
		$links = Schema::table( 'links' );
		$pairs = $nodes ? $wpdb->get_results( 'SELECT before_id, after_id FROM ' . $links . ' WHERE after_id IN (' . Db::ids( $nodes ) . ')', ARRAY_A ) : array();
		$pairs = $pairs ? $pairs : array();
		$in    = array_flip( array_map( static fn( $id ) => 'n' . $id, $nodes ) );
		$other = array_values( array_diff( array_map( 'intval', array_column( $pairs, 'before_id' ) ), $nodes ) );
		$rows  = $other ? $wpdb->get_results( 'SELECT id, title, status, is_archived FROM ' . Schema::table( 'nodes' ) . ' WHERE id IN (' . Db::ids( $other ) . ')', ARRAY_A ) : array();
		$rows  = array_column( $rows ? $rows : array(), null, 'id' );
		$oinfo = $other ? self::blocks_info( $user_id, $other, array(), $today ) : array();

		foreach ( $out as &$e ) {
			$key           = $e['key'];
			$e['planned']  = $info[ $key ]['planned'] ?? 0;
			$e['future']   = $info[ $key ]['next'] ?? null;
			$e['after']    = array();
			$e['wait_day'] = null;
			$e['waits']    = array();
			if ( 'node' !== $e['kind'] ) {
				continue;
			}
			foreach ( $pairs as $p ) {
				if ( (int) $p['after_id'] !== $e['id'] ) {
					continue;
				}
				$b = (int) $p['before_id'];
				if ( isset( $in[ 'n' . $b ] ) ) {
					// Предшественник уже стоит в календаре — не раньше его последнего будущего блока.
					$e['after'][] = 'n' . $b;
					if ( null !== ( $info[ 'n' . $b ]['last'] ?? null ) ) {
						$e['wait_day'] = max( (string) $e['wait_day'], $info[ 'n' . $b ]['last'] );
					}
					continue;
				}
				$r = $rows[ $b ] ?? null;
				if ( ! $r || 'done' === $r['status'] || (int) $r['is_archived'] ) {
					continue;
				}
				$day = $oinfo[ 'n' . $b ]['last'] ?? null;
				if ( null !== $day ) {
					$e['wait_day'] = max( (string) $e['wait_day'], $day );
				} else {
					$e['waits'][] = (string) $r['title'];
				}
			}
		}
		unset( $e );
		return $out;
	}

	/**
	 * По задачам и делам: сумма длительностей всех блоков (серия — один раз), ближайший и последний день будущих
	 * несделанных блоков (у серии повтора — ближайший повтор).
	 *
	 * @param int    $user_id Пользователь.
	 * @param int[]  $nodes   Задачи.
	 * @param int[]  $items   Дела.
	 * @param string $today   Сегодня.
	 * @return array<string,array{planned:int,next:?string,last:?string}>
	 */
	private static function blocks_info( int $user_id, array $nodes, array $items, string $today ): array {
		global $wpdb;
		$blocks = Schema::table( 'blocks' );
		$where  = array();
		if ( $nodes ) {
			$where[] = 'node_id IN (' . Db::ids( $nodes ) . ')';
		}
		if ( $items ) {
			$where[] = 'item_id IN (' . Db::ids( $items ) . ')';
		}
		if ( ! $where ) {
			return array();
		}
		$rows = $wpdb->get_results( $wpdb->prepare( 'SELECT ' . Blocks::COLS . " FROM $blocks WHERE user_id = %d AND (" . implode( ' OR ', $where ) . ')', $user_id ), ARRAY_A );
		$out  = array();
		foreach ( array_map( array( Blocks::class, 'cast' ), $rows ? $rows : array() ) as $row ) {
			$key                    = null !== $row['node_id'] ? 'n' . $row['node_id'] : 'i' . $row['item_id'];
			$out[ $key ]          ??= array(
				'planned' => 0,
				'next'    => null,
				'last'    => null,
			);
			$out[ $key ]['planned'] += (int) $row['duration_min'];
			if ( ! Blocks::is_open( $row, $today ) ) {
				continue;
			}
			if ( null !== $row['repeat_kind'] ) {
				$next = Calendar::next_on_or_after( $row, $today );
				$last = $next;
			} else {
				$next = max( $row['day'], $today );
				$last = $row['day_end'] ?? $row['day'];
			}
			$out[ $key ]['next'] = null === $out[ $key ]['next'] ? $next : min( $out[ $key ]['next'], $next );
			$out[ $key ]['last'] = null === $out[ $key ]['last'] ? $last : max( $out[ $key ]['last'], $last );
		}
		return $out;
	}

	/**
	 * POST /plan/layout/apply: блоки по присланному предложению одной транзакцией. Всё присланное проверяется заново;
	 * задача или дело, у которых уже есть будущий несделанный блок, пропускаются — повторная отправка дублей не создаёт.
	 *
	 * @param int   $user_id Пользователь.
	 * @param mixed $list    Блоки: kind (node|item), id, day, duration_min (null или 5–1440).
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function apply( int $user_id, mixed $list ) {
		$bad = static fn( string $message ) => Db::bad( 'office_bad_layout', $message );
		if ( ! is_array( $list ) || ! $list || ! array_is_list( $list ) || count( $list ) > self::APPLY_MAX ) {
			return $bad( sprintf( 'Раскладка: от 1 до %d блоков.', self::APPLY_MAX ) );
		}
		$today = Calendar::today();
		$last  = Calendar::add( $today, self::START_MAX + self::HORIZON );
		$int   = static fn( mixed $v ): ?int => is_int( $v ) || ( is_string( $v ) && ctype_digit( $v ) && strlen( $v ) < 10 ) ? (int) $v : null;
		$clean = array();
		$seen  = array();
		foreach ( $list as $entry ) {
			if ( ! is_array( $entry ) || array_diff_key( $entry, array_flip( array( 'kind', 'id', 'day', 'duration_min' ) ) ) ) {
				return $bad( 'Блок раскладки: поля kind, id, day, duration_min.' );
			}
			$kind = $entry['kind'] ?? null;
			$id   = $int( $entry['id'] ?? null );
			$day  = Calendar::date( $entry['day'] ?? null );
			if ( ! in_array( $kind, array( 'node', 'item' ), true ) || null === $id || $id <= 0 ) {
				return $bad( 'Блок раскладки: задача или дело.' );
			}
			if ( null === $day || $day < $today || $day > $last ) {
				return $bad( 'День блока: от сегодня и не дальше горизонта раскладки.' );
			}
			$dur = $entry['duration_min'] ?? null;
			if ( null !== $dur ) {
				$dur = $int( $dur );
				if ( null === $dur || $dur < 5 || $dur > 1440 ) {
					return $bad( 'Длительность: от 5 минут до 24 часов.' );
				}
			}
			$key = $kind . $id;
			if ( isset( $seen[ $key ][ $day ] ) ) {
				return $bad( 'В раскладке один день у задачи повторяется.' );
			}
			$seen[ $key ][ $day ] = true;
			if ( count( $seen[ $key ] ) > self::HORIZON ) {
				return $bad( 'Слишком много частей у одной задачи.' );
			}
			$clean[] = array(
				'kind'         => $kind,
				'id'           => $id,
				'day'          => $day,
				'duration_min' => $dur,
			);
		}

		$nodes = array_values( array_unique( array_column( array_filter( $clean, static fn( $b ) => 'node' === $b['kind'] ), 'id' ) ) );
		$items = array_values( array_unique( array_column( array_filter( $clean, static fn( $b ) => 'item' === $b['kind'] ), 'id' ) ) );
		$open  = Plan_Sort::open_task_ids( $user_id );
		foreach ( $nodes as $id ) {
			if ( ! isset( $open[ $id ] ) ) {
				return Db::conflict( 'office_stale', 'Задача недоступна: она готова, в архиве или убрана из календаря. Покажи раскладку заново.' );
			}
		}
		global $wpdb;
		$table = Schema::table( 'plan_items' );
		if ( $items ) {
			$own = array_map( 'intval', (array) $wpdb->get_col( $wpdb->prepare( "SELECT id FROM $table WHERE user_id = %d AND node_id IS NULL AND is_done = 0 AND id IN (" . Db::ids( $items ) . ')', $user_id ) ) );
			if ( array_diff( $items, $own ) ) {
				return Db::conflict( 'office_stale', 'Дело исчезло или уже сделано. Покажи раскладку заново.' );
			}
		}

		$lock = 'office_layout_' . $user_id;
		if ( 1 !== (int) $wpdb->get_var( $wpdb->prepare( 'SELECT GET_LOCK(%s, 5)', $lock ) ) ) {
			return Db::conflict( 'office_busy', 'Раскладка уже сохраняется. Подожди и обнови страницу.' );
		}
		$result = Db::transaction(
			static function () use ( $user_id, $clean, $nodes, $items, $today ) {
				$info    = self::blocks_info( $user_id, $nodes, $items, $today );
				$created = array();
				$skipped = array();
				foreach ( $clean as $b ) {
					$key = ( 'node' === $b['kind'] ? 'n' : 'i' ) . $b['id'];
					if ( null !== ( $info[ $key ]['next'] ?? null ) ) {
						$skipped[ $key ] = array(
							'kind' => $b['kind'],
							'id'   => $b['id'],
						);
						continue;
					}
					$block = Blocks::create(
						$user_id,
						array(
							$b['kind'] . '_id' => $b['id'],
							'day'              => $b['day'],
							'duration_min'     => $b['duration_min'],
						)
					);
					if ( is_wp_error( $block ) ) {
						return $block;
					}
					$created[] = $block;
				}
				return array(
					'created' => $created,
					'skipped' => array_values( $skipped ),
				);
			}
		);
		$wpdb->query( $wpdb->prepare( 'SELECT RELEASE_LOCK(%s)', $lock ) );
		return $result;
	}
}
