<?php
/**
 * Календарь: даты, повторы, дни с блоками и сроками, «Не сделано», «Не распределено» (шаг 9.2; ТЗ, раздел 11).
 *
 * @package Office\Core
 */

namespace Office\Core;

defined( 'ABSPATH' ) || exit;

// phpcs:disable WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared, WordPress.DB.PreparedSQL.NotPrepared -- свои таблицы, имена из Schema::table(), списки id приведены к int, даты проверены Calendar::date().

/**
 * Даты календаря — календарные, в часовом поясе сайта (№ 431). Повторы в базе не размножаются: хранится правило,
 * повторы вычисляются для запрошенного диапазона.
 */
final class Calendar {

	public const KINDS             = array( 'daily', 'weekdays', 'days', 'weeks', 'monthly', 'yearly' );
	public const RANGE_MAX         = 62;
	public const LIST_MAX          = 300;
	public const DESCRIPTION_CHARS = 200;
	public const TODAY_MISSED      = 20;

	/**
	 * Сегодня в часовом поясе сайта.
	 */
	public static function today(): string {
		return wp_date( 'Y-m-d' );
	}

	/**
	 * Дата ГГГГ-ММ-ДД или null. Годы 2000–2100: за ними срок или блок — опечатка.
	 *
	 * @param mixed $value Значение от клиента.
	 */
	public static function date( mixed $value ): ?string {
		if ( ! is_string( $value ) || ! preg_match( '/^(\d{4})-(\d{2})-(\d{2})$/', $value, $m ) ) {
			return null;
		}
		if ( ! checkdate( (int) $m[2], (int) $m[3], (int) $m[1] ) || (int) $m[1] < 2000 || (int) $m[1] > 2100 ) {
			return null;
		}
		return $value;
	}

	/**
	 * Номер дня: число суток от начала эпохи. Арифметика дат идёт в UTC, поэтому переход на летнее время её не сдвигает.
	 *
	 * @param string $date Проверенная дата.
	 */
	public static function num( string $date ): int {
		return intdiv( (int) gmmktime( 0, 0, 0, (int) substr( $date, 5, 2 ), (int) substr( $date, 8, 2 ), (int) substr( $date, 0, 4 ) ), 86400 );
	}

	/**
	 * Дата по номеру дня.
	 *
	 * @param int $num Номер дня.
	 */
	public static function from_num( int $num ): string {
		return gmdate( 'Y-m-d', $num * 86400 );
	}

	/**
	 * Дата через $days суток.
	 *
	 * @param string $date Проверенная дата.
	 * @param int    $days Сдвиг.
	 */
	public static function add( string $date, int $days ): string {
		return self::from_num( self::num( $date ) + $days );
	}

	/**
	 * День недели: 0 — понедельник, 6 — воскресенье.
	 *
	 * @param string $date Проверенная дата.
	 */
	public static function weekday( string $date ): int {
		return ( (int) gmdate( 'N', self::num( $date ) * 86400 ) ) - 1;
	}

	/**
	 * Дни блока в диапазоне: у повтора — даты повторов, у многодневного — каждый его день, у обычного — его день.
	 * Месячный повтор: число из даты блока, а если такого числа в месяце нет — последний день месяца; годовой:
	 * 29 февраля в невисокосный год — 28-е (№ 419).
	 *
	 * @param array<string,mixed> $block Строка блока (Blocks::cast()).
	 * @param string              $from  Начало диапазона.
	 * @param string              $to    Конец диапазона, включительно.
	 * @return list<string>
	 */
	public static function occurrences( array $block, string $from, string $to ): array {
		$start = self::num( $block['day'] );
		$lo    = max( self::num( $from ), $start );
		$hi    = self::num( $to );
		$kind  = $block['repeat_kind'];

		if ( null === $kind ) {
			$hi = min( $hi, null !== $block['day_end'] ? self::num( $block['day_end'] ) : $start );
			return $lo > $hi ? array() : array_map( array( self::class, 'from_num' ), range( $lo, $hi ) );
		}
		if ( null !== $block['repeat_until'] ) {
			$hi = min( $hi, self::num( $block['repeat_until'] ) );
		}
		if ( $lo > $hi ) {
			return array();
		}

		$out = array();
		switch ( $kind ) {
			case 'daily':
				$out = range( $lo, $hi );
				break;
			case 'weekdays':
				$mask = (int) $block['repeat_days'];
				for ( $d = $lo; $d <= $hi; $d++ ) {
					if ( $mask & ( 1 << self::weekday( self::from_num( $d ) ) ) ) {
						$out[] = $d;
					}
				}
				break;
			case 'days':
			case 'weeks':
				$step = max( 1, (int) $block['repeat_n'] ) * ( 'weeks' === $kind ? 7 : 1 );
				for ( $d = $start + $step * intdiv( $lo - $start + $step - 1, $step ); $d <= $hi; $d += $step ) {
					$out[] = $d;
				}
				break;
			case 'monthly':
			case 'yearly':
				$day   = (int) substr( $block['day'], 8, 2 );
				$month = (int) substr( $block['day'], 5, 2 );
				$y     = (int) gmdate( 'Y', $lo * 86400 );
				$m     = 'yearly' === $kind ? $month : (int) gmdate( 'n', $lo * 86400 );
				while ( true ) {
					$last = (int) gmdate( 't', gmmktime( 0, 0, 0, $m, 1, $y ) );
					$d    = intdiv( (int) gmmktime( 0, 0, 0, $m, min( $day, $last ), $y ), 86400 );
					if ( $d > $hi ) {
						break;
					}
					if ( $d >= $lo ) {
						$out[] = $d;
					}
					if ( 'yearly' === $kind ) {
						++$y;
					} elseif ( 12 === $m ) {
						$m = 1;
						++$y;
					} else {
						++$m;
					}
				}
				break;
		}
		return array_map( array( self::class, 'from_num' ), $out );
	}

	/**
	 * Сколько суток достаточно просмотреть, чтобы найти соседний повтор правила.
	 *
	 * @param array<string,mixed> $block Строка блока.
	 */
	private static function window( array $block ): int {
		return match ( $block['repeat_kind'] ) {
			'days'    => max( 1, (int) $block['repeat_n'] ),
			'weeks'   => 7 * max( 1, (int) $block['repeat_n'] ),
			'monthly' => 62,
			'yearly'  => 732,
			default   => 7,
		};
	}

	/**
	 * Последний день блока не позже даты (у повтора — последний повтор) или null.
	 *
	 * @param array<string,mixed> $block Строка блока.
	 * @param string              $date  Дата.
	 */
	public static function last_on_or_before( array $block, string $date ): ?string {
		$list = self::occurrences( $block, self::add( $date, -self::window( $block ) ), $date );
		return $list ? end( $list ) : null;
	}

	/**
	 * Первый день блока не раньше даты (у повтора — ближайший повтор) или null.
	 *
	 * @param array<string,mixed> $block Строка блока.
	 * @param string              $date  Дата.
	 */
	public static function next_on_or_after( array $block, string $date ): ?string {
		$from = max( $date, $block['day'] );
		$list = self::occurrences( $block, $from, self::add( $from, self::window( $block ) ) );
		return $list ? $list[0] : null;
	}

	/**
	 * Сведения о том, к чему привязаны блоки и сроки: задачи и подзадачи, проекты, дела пользователя. Узел в архиве
	 * или внутри архивного помечен `hidden`: его блоки и сроки скрыты и возвращаются вместе с ним.
	 *
	 * @param int   $user_id  Пользователь.
	 * @param int[] $node_ids Узлы.
	 * @param int[] $item_ids Дела.
	 * @return array{node:array<int,array<string,mixed>>,item:array<int,array<string,mixed>>}
	 */
	public static function targets( int $user_id, array $node_ids, array $item_ids ): array {
		global $wpdb;
		$out = array(
			'node' => array(),
			'item' => array(),
		);

		$node_ids = array_values( array_unique( array_filter( array_map( 'intval', $node_ids ) ) ) );
		if ( $node_ids ) {
			$nodes = Schema::table( 'nodes' );
			$pairs = $wpdb->get_results( "SELECT id, project_id FROM $nodes WHERE id IN (" . Db::ids( $node_ids ) . ')', ARRAY_A );
			$maps  = array();
			foreach ( $pairs ? $pairs : array() as $pair ) {
				$pid          = (int) $pair['project_id'];
				$maps[ $pid ] = $maps[ $pid ] ?? Nodes::project_rows( $pid );
				$row          = $maps[ $pid ][ (int) $pair['id'] ] ?? null;
				$project      = $maps[ $pid ][ $pid ] ?? null;
				if ( $row && $project ) {
					$out['node'][ $row['id'] ] = self::node_target( $row, $project, Nodes::is_hidden( $row, $maps[ $pid ] ) );
				}
			}
		}

		$tasks = array_keys( array_filter( $out['node'], static fn( $t ) => 'task' === $t['kind'] ) );
		foreach ( self::descriptions( $tasks ) as $id => $text ) {
			$out['node'][ $id ]['description'] = $text;
		}

		$item_ids = array_values( array_unique( array_filter( array_map( 'intval', $item_ids ) ) ) );
		if ( $item_ids ) {
			$items = Schema::table( 'plan_items' );
			$rows  = $wpdb->get_results( $wpdb->prepare( "SELECT id, title, description_html, is_done, category_id, flag, due_on, estimate_min, step_ref FROM $items WHERE user_id = %d AND node_id IS NULL AND id IN (" . Db::ids( $item_ids ) . ')', $user_id ), ARRAY_A );
			$rows  = $rows ? $rows : array();
			$links = Step_Links::context( array_values( array_filter( array_column( $rows, 'step_ref' ) ) ) );
			foreach ( $rows as $row ) {
				$out['item'][ (int) $row['id'] ] = array_replace( self::item_target( $row ), self::step_part( $row, $links ) );
			}
		}
		return $out;
	}

	/**
	 * Описание для окна дела: начало первого поста задачи (порядок постов владелицы), простым текстом, до DESCRIPTION_CHARS
	 * знаков по границе слова. Без постов — пустая строка; у поста без текста берётся его заголовок.
	 *
	 * @param int[] $node_ids Задачи и подзадачи.
	 * @return array<int,string> Узел => текст.
	 */
	private static function descriptions( array $node_ids ): array {
		global $wpdb;
		$node_ids = array_values( array_unique( array_filter( array_map( 'intval', $node_ids ) ) ) );
		if ( ! $node_ids ) {
			return array();
		}
		$notes = Schema::table( 'notes' );
		$rows  = $wpdb->get_results( "SELECT node_id, id FROM $notes WHERE scope = 'task' AND node_id IN (" . Db::ids( $node_ids ) . ') ORDER BY node_id, position, created_at, id', ARRAY_A );
		$pick  = array();
		foreach ( $rows ? $rows : array() as $r ) {
			$pick[ (int) $r['node_id'] ] ??= (int) $r['id'];
		}
		$out = array_fill_keys( $node_ids, '' );
		if ( ! $pick ) {
			return $out;
		}
		$texts = $wpdb->get_results( 'SELECT id, title, LEFT(content_text, ' . ( self::DESCRIPTION_CHARS * 3 ) . ' ) AS body FROM ' . $notes . ' WHERE id IN (' . Db::ids( array_values( $pick ) ) . ')', OBJECT_K ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- числа приведены к целым в Db::ids().
		foreach ( $pick as $node_id => $note_id ) {
			$row = $texts[ $note_id ] ?? null;
			if ( ! $row ) {
				continue;
			}
			$text            = trim( (string) preg_replace( '/\s+/u', ' ', '' !== trim( (string) $row->body ) ? (string) $row->body : (string) $row->title ) );
			$out[ $node_id ] = self::cut_words( $text, self::DESCRIPTION_CHARS );
		}
		return $out;
	}

	/**
	 * Обрезка по границе слова с многоточием; короткий текст возвращается как есть.
	 *
	 * @param string $text Текст в одну строку.
	 * @param int    $max  Предел знаков.
	 */
	private static function cut_words( string $text, int $max ): string {
		if ( mb_strlen( $text, 'UTF-8' ) <= $max ) {
			return $text;
		}
		$head = mb_substr( $text, 0, $max, 'UTF-8' );
		$sp   = mb_strrpos( $head, ' ', 0, 'UTF-8' );
		if ( false !== $sp && $sp >= (int) ( $max * 0.6 ) ) {
			$head = mb_substr( $head, 0, $sp, 'UTF-8' );
		}
		return rtrim( $head, " ,.;:—-\t" ) . '…';
	}

	/**
	 * Задача, подзадача или проект в ответе календаря.
	 *
	 * @param array<string,mixed> $row     Узел (Nodes::project_rows()).
	 * @param array<string,mixed> $project Его проект.
	 * @param bool                $hidden  В архиве или внутри архивного.
	 * @return array<string,mixed>
	 */
	private static function node_target( array $row, array $project, bool $hidden ): array {
		$out = array(
			'kind'         => 0 === $row['depth'] ? 'project' : 'task',
			'id'           => $row['id'],
			'title'        => $row['title'],
			'url'          => Nodes::url( $row ),
			'category_id'  => $project['category_id'],
			'calendar_off' => $project['calendar_off'],
			'due_on'       => $row['due_on'],
			'hidden'       => $hidden,
		);
		if ( 0 === $row['depth'] ) {
			$out['status'] = in_array( $row['status'], Projects::STATUSES, true ) ? $row['status'] : 'none';
		}
		if ( $row['depth'] >= 2 ) {
			$out['status']       = in_array( $row['status'], Projects::STATUSES, true ) ? $row['status'] : 'none';
			$out['flag']         = in_array( $row['flag'], Nodes::FLAGS, true ) ? $row['flag'] : 'none';
			$out['estimate_min'] = $row['estimate_min'];
			$out['project']      = array(
				'id'    => $project['id'],
				'title' => $project['title'],
				'url'   => Nodes::url( $project ),
			);
		}
		return $out;
	}

	/**
	 * Связь дела с шагом «Пути к цели» в ответе календаря: адрес страницы, проект и этап. Пусто у дела без связи и у связи,
	 * которую не показать (страница выключена); у дела архивного проекта `hidden`, как у его задач.
	 *
	 * @param array<string,mixed>                $row   Строка plan_items.
	 * @param array<string,array<string,mixed>>  $links Step_Links::context().
	 * @return array<string,mixed>
	 */
	private static function step_part( array $row, array $links ): array {
		$link = empty( $row['step_ref'] ) ? null : ( $links[ $row['step_ref'] ] ?? null );
		if ( ! empty( $link['hidden'] ) ) {
			return array( 'hidden' => true );
		}
		return $link ? array(
			'url'     => $link['url'],
			'project' => $link['project'],
			'stage'   => $link['stage'],
		) : array();
	}

	/**
	 * Дело без проекта в ответе календаря.
	 *
	 * @param array<string,mixed> $row Строка plan_items.
	 * @return array<string,mixed>
	 */
	private static function item_target( array $row ): array {
		return array(
			'kind'             => 'item',
			'id'               => (int) $row['id'],
			'title'            => (string) $row['title'],
			'description_html' => (string) ( $row['description_html'] ?? '' ),
			'done'         => (bool) (int) $row['is_done'],
			'category_id'  => null === $row['category_id'] ? null : (int) $row['category_id'],
			'flag'         => in_array( $row['flag'] ?? null, Nodes::FLAGS, true ) ? $row['flag'] : 'none',
			'due_on'       => empty( $row['due_on'] ) ? null : (string) $row['due_on'],
			'estimate_min' => null === $row['estimate_min'] ? null : (int) $row['estimate_min'],
			'hidden'       => false,
		);
	}

	/**
	 * Дни диапазона: лимит, резерв, загрузка, блоки с развёрнутыми повторами и сроки; отдельно список «Не сделано».
	 *
	 * @param int   $user_id Пользователь.
	 * @param mixed $from    Первый день.
	 * @param mixed $to      Последний день, включительно; не больше RANGE_MAX дней.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function range( int $user_id, mixed $from, mixed $to ) {
		$from = self::date( $from );
		$to   = self::date( $to );
		if ( null === $from || null === $to || $to < $from ) {
			return Db::bad( 'office_bad_range', 'Диапазон: две даты, конец не раньше начала.' );
		}
		if ( self::num( $to ) - self::num( $from ) >= self::RANGE_MAX ) {
			return Db::bad( 'office_bad_range', sprintf( 'За один запрос не больше %d дней.', self::RANGE_MAX ) );
		}

		global $wpdb;
		$blocks = Schema::table( 'blocks' );
		$nodes  = Schema::table( 'nodes' );
		$items  = Schema::table( 'plan_items' );
		$today  = self::today();

		$rows = $wpdb->get_results(
			$wpdb->prepare(
				'SELECT ' . Blocks::COLS . " FROM $blocks WHERE user_id = %d AND day <= %s AND (
					(repeat_kind IS NULL AND COALESCE(day_end, day) >= %s) OR (repeat_kind IS NOT NULL AND (repeat_until IS NULL OR repeat_until >= %s))
				) ORDER BY id",
				$user_id,
				$to,
				$from,
				$from
			),
			ARRAY_A
		);
		$rows = array_map( array( Blocks::class, 'cast' ), $rows ? $rows : array() );

		$due_nodes = $wpdb->get_col( $wpdb->prepare( "SELECT id FROM $nodes WHERE due_on BETWEEN %s AND %s AND depth <> 1", $from, $to ) );
		$due_items = $wpdb->get_col( $wpdb->prepare( "SELECT id FROM $items WHERE user_id = %d AND node_id IS NULL AND due_on BETWEEN %s AND %s", $user_id, $from, $to ) );
		$missed    = self::missed_rows( $user_id, $today );

		$targets = self::targets(
			$user_id,
			array_merge( array_column( $rows, 'node_id' ), $due_nodes, array_column( $missed['blocks'], 'node_id' ), $missed['nodes'] ),
			array_merge( array_column( $rows, 'item_id' ), $due_items, array_column( $missed['blocks'], 'item_id' ), $missed['items'] )
		);
		$marks   = Blocks::marks( array_column( array_filter( $rows, static fn( $r ) => null !== $r['repeat_kind'] ), 'id' ), $from, $to );
		$open    = Blocks::open_counts( $user_id, array_column( $rows, 'node_id' ), array_column( $rows, 'item_id' ) );

		$settings = Settings::calendar();
		$days     = array();
		for ( $d = self::num( $from ); $d <= self::num( $to ); $d++ ) {
			$date          = self::from_num( $d );
			$limit         = $settings['limits_min'][ self::weekday( $date ) ];
			$days[ $date ] = array(
				'date'        => $date,
				'weekday'     => self::weekday( $date ),
				'limit_min'   => $limit,
				'reserve_min' => $limit > 0 ? min( $settings['reserve_min'], $limit ) : 0,
				'load_min'    => 0,
				'parallel_min' => 0,
				'blocks'      => array(),
				'due'         => array(),
			);
		}

		$slots = array();
		foreach ( $rows as $row ) {
			$target = self::target_of( $row, $targets );
			if ( ! $target || $target['hidden'] ) {
				continue;
			}
			foreach ( self::occurrences( $row, $from, $to ) as $date ) {
				$state = null !== $row['repeat_kind'] ? ( $marks[ $row['id'] ][ $date ] ?? null ) : ( $row['is_done'] ? 'done' : null );
				// Пропущенный повтор («Убрать») в дне не стоит и в загрузку не входит.
				if ( 'skipped' === $state ) {
					continue;
				}
				$occurrence = Blocks::occurrence( $row, $date, $state, $target );
				// Галочке нужен выбор «Сделано сегодня» или «Задача готова» (то же правило, что в today_data()).
				$occurrence['ask']         = null !== $row['repeat_kind'] || ( $open[ null !== $row['node_id'] ? 'n' . $row['node_id'] : 'i' . $row['item_id'] ] ?? 0 ) > 1;
				$days[ $date ]['blocks'][] = $occurrence;
				// Блоки без длительности и многодневные без времени в сумму не входят.
				if ( null === $row['day_end'] || null !== $occurrence['start_min'] ) {
					$slots[ $date ][] = array( $occurrence['start_min'], $occurrence['duration_min'] );
				}
			}
		}
		foreach ( $slots as $date => $list ) {
			$days[ $date ]['load_min']     = self::load_minutes( $list );
			$days[ $date ]['parallel_min'] = self::parallel_minutes( $list );
		}
		foreach ( $days as &$day ) {
			usort( $day['blocks'], array( Blocks::class, 'by_day_order' ) );
		}
		unset( $day );

		foreach ( array( 'node' => $due_nodes, 'item' => $due_items ) as $type => $ids ) {
			foreach ( array_map( 'intval', $ids ) as $id ) {
				$target = $targets[ $type ][ $id ] ?? null;
				if ( $target && ! $target['hidden'] && isset( $days[ $target['due_on'] ] ) ) {
					$days[ $target['due_on'] ]['due'][] = $target;
				}
			}
		}

		return array(
			'today'  => $today,
			'from'   => $from,
			'to'     => $to,
			'days'   => array_values( $days ),
			'missed' => self::missed( $missed, $targets ),
		);
	}

	/**
	 * Загрузка дня в минутах (ТЗ, 11.3): дела, идущие в одно время, считаются один раз. Блоки со временем начала —
	 * объединение их интервалов (конец не позже 24:00, касание не пересечение); блоки без времени начала, но с
	 * длительностью, складываются; блоки без длительности не входят.
	 *
	 * @param array<int,array{0:int|string|null,1:int|string|null}> $slots Пары [начало в минутах от полуночи или null, длительность или null].
	 */
	public static function load_minutes( array $slots ): int {
		$total = 0;
		$spans = array();
		foreach ( $slots as $slot ) {
			$duration = (int) ( $slot[1] ?? 0 );
			if ( $duration <= 0 ) {
				continue;
			}
			if ( null === ( $slot[0] ?? null ) ) {
				$total += $duration;
				continue;
			}
			$start = (int) $slot[0];
			$end   = min( 1440, $start + $duration );
			if ( $end > $start ) {
				$spans[] = array( $start, $end );
			}
		}
		usort( $spans, static fn( $a, $b ) => $a[0] <=> $b[0] );
		$from = null;
		$to   = null;
		foreach ( $spans as $span ) {
			if ( null === $to || $span[0] > $to ) {
				$total += null === $to ? 0 : $to - $from;
				$from   = $span[0];
				$to     = $span[1];
			} else {
				$to = max( $to, $span[1] );
			}
		}
		return $total + ( null === $to ? 0 : $to - $from );
	}

	/**
	 * Сколько минут дня заняты двумя и более делами одновременно (часть загрузки, которую даёт load_minutes()): считаются
	 * только блоки со временем начала и длительностью, конец не позже 24:00, касание не пересечение. Блоки без времени
	 * начала ни с чем не накладываются.
	 *
	 * @param array<int,array{0:int|string|null,1:int|string|null}> $slots Пары [начало в минутах от полуночи или null, длительность или null].
	 */
	public static function parallel_minutes( array $slots ): int {
		$events = array();
		foreach ( $slots as $slot ) {
			$duration = (int) ( $slot[1] ?? 0 );
			if ( $duration <= 0 || null === ( $slot[0] ?? null ) ) {
				continue;
			}
			$start = (int) $slot[0];
			$end   = min( 1440, $start + $duration );
			if ( $end > $start ) {
				$events[] = array( $start, 1 );
				$events[] = array( $end, -1 );
			}
		}
		usort( $events, static fn( $a, $b ) => array( $a[0], $a[1] ) <=> array( $b[0], $b[1] ) );
		$total = 0;
		$depth = 0;
		$since = 0;
		foreach ( $events as $event ) {
			if ( $depth >= 2 ) {
				$total += $event[0] - $since;
			}
			$depth += $event[1];
			$since  = $event[0];
		}
		return $total;
	}

	/**
	 * Сегодняшний день для блока «Сегодня» и напоминаний (шаг 9.3; ТЗ, 11.4): день с блоками и сроками, сколько
	 * блоков не сделано и сколько сроков прошло (и первые TODAY_MISSED строк списка, сначала давние), который час
	 * на сайте (секунды от полуночи в его часовом поясе) и настройки показа. У блока `ask` — галочке
	 * нужен выбор «Сделано сегодня» или «Задача готова»: это повтор либо у задачи есть другие несделанные блоки
	 * (то же правило, по которому Blocks::mark() без `finish` решает сам).
	 *
	 * @param int $user_id Пользователь.
	 * @return array<string,mixed>
	 */
	public static function today_data( int $user_id ): array {
		$today  = self::today();
		$range  = self::range( $user_id, $today, $today );
		$day    = $range['days'][0];
		$open   = Blocks::open_counts( $user_id, array_column( $day['blocks'], 'node_id' ), array_column( $day['blocks'], 'item_id' ) );
		$missed = array(
			'blocks' => 0,
			'due'    => 0,
			'list'   => array(),
		);
		foreach ( $range['missed'] as $row ) {
			++$missed[ 'block' === $row['type'] ? 'blocks' : 'due' ];
			if ( count( $missed['list'] ) < self::TODAY_MISSED ) {
				$target           = 'block' === $row['type'] ? $row['block']['target'] : $row['target'];
				$block            = 'block' === $row['type'] ? $row['block'] : null;
				$missed['list'][] = array(
					'type'         => $row['type'],
					'date'         => $row['date'],
					'kind'         => $target['kind'],
					'title'        => $target['title'],
					'url'          => $target['url'] ?? null,
					'project'      => $target['project']['title'] ?? null,
					'block_id'     => $block ? $block['id'] : null,
					'movable'      => $block ? ( null === $block['repeat_kind'] && null === $block['day_end'] ) : false,
					'duration_min' => $block ? $block['duration_min'] : null,
				);
			}
		}
		foreach ( $day['blocks'] as &$block ) {
			$key          = null !== $block['node_id'] ? 'n' . $block['node_id'] : 'i' . $block['item_id'];
			$block['ask'] = null !== $block['repeat_kind'] || ( $open[ $key ] ?? 0 ) > 1;
		}
		unset( $block );
		$settings = Settings::calendar();
		return array(
			'today'     => $today,
			'now_sec'   => (int) wp_date( 'G' ) * 3600 + (int) wp_date( 'i' ) * 60 + (int) wp_date( 's' ),
			'day'       => $day,
			'missed'    => $missed,
			'parts'     => $settings['today_parts'],
			'reminders' => $settings['reminders'],
		);
	}

	/**
	 * К чему привязан блок.
	 *
	 * @param array<string,mixed>                                                            $row     Строка блока.
	 * @param array{node:array<int,array<string,mixed>>,item:array<int,array<string,mixed>>} $targets Сведения из targets().
	 * @return array<string,mixed>|null
	 */
	public static function target_of( array $row, array $targets ): ?array {
		return null !== $row['node_id'] ? ( $targets['node'][ $row['node_id'] ] ?? null ) : ( $targets['item'][ (int) $row['item_id'] ] ?? null );
	}

	/**
	 * Сырьё для «Не сделано»: блоки без отметки, день которых прошёл (у серии — только последний прошедший повтор,
	 * если он без отметки), и задачи, проекты и дела с прошедшим сроком.
	 *
	 * @param int    $user_id Пользователь.
	 * @param string $today   Сегодня.
	 * @return array{blocks:list<array<string,mixed>>,nodes:list<int>,items:list<int>}
	 */
	private static function missed_rows( int $user_id, string $today ): array {
		global $wpdb;
		$blocks = Schema::table( 'blocks' );
		$nodes  = Schema::table( 'nodes' );
		$items  = Schema::table( 'plan_items' );
		$limit  = self::LIST_MAX;

		$single = $wpdb->get_results(
			$wpdb->prepare( 'SELECT ' . Blocks::COLS . " FROM $blocks WHERE user_id = %d AND repeat_kind IS NULL AND is_done = 0 AND COALESCE(day_end, day) < %s ORDER BY day, id LIMIT $limit", $user_id, $today ),
			ARRAY_A
		);
		$out    = array();
		foreach ( array_map( array( Blocks::class, 'cast' ), $single ? $single : array() ) as $row ) {
			$row['date'] = $row['day'];
			$out[]       = $row;
		}

		$series = $wpdb->get_results(
			$wpdb->prepare( 'SELECT ' . Blocks::COLS . " FROM $blocks WHERE user_id = %d AND repeat_kind IS NOT NULL AND day < %s ORDER BY id LIMIT $limit", $user_id, $today ),
			ARRAY_A
		);
		$last   = array();
		foreach ( array_map( array( Blocks::class, 'cast' ), $series ? $series : array() ) as $row ) {
			$date = self::last_on_or_before( $row, self::add( $today, -1 ) );
			if ( null !== $date ) {
				$row['date']        = $date;
				$last[ $row['id'] ] = $row;
			}
		}
		if ( $last ) {
			$marked = array();
			$dates  = array_column( $last, 'date' );
			foreach ( Blocks::marks( array_keys( $last ), min( $dates ), max( $dates ) ) as $block_id => $by_day ) {
				if ( isset( $by_day[ $last[ $block_id ]['date'] ] ) ) {
					$marked[ $block_id ] = true;
				}
			}
			foreach ( $last as $block_id => $row ) {
				if ( ! isset( $marked[ $block_id ] ) ) {
					$out[] = $row;
				}
			}
		}

		return array(
			'blocks' => $out,
			'nodes'  => array_map( 'intval', (array) $wpdb->get_col( $wpdb->prepare( "SELECT id FROM $nodes WHERE due_on < %s AND depth <> 1 AND is_archived = 0 AND (depth = 0 OR status IS NULL OR status <> 'done') ORDER BY due_on, id LIMIT $limit", $today ) ) ),
			'items'  => array_map( 'intval', (array) $wpdb->get_col( $wpdb->prepare( "SELECT id FROM $items WHERE user_id = %d AND node_id IS NULL AND due_on < %s AND is_done = 0 ORDER BY due_on, id LIMIT $limit", $user_id, $today ) ) ),
		);
	}

	/**
	 * Список «Не сделано» по дате: сначала давнее.
	 *
	 * @param array{blocks:list<array<string,mixed>>,nodes:list<int>,items:list<int>}        $rows    Сырьё.
	 * @param array{node:array<int,array<string,mixed>>,item:array<int,array<string,mixed>>} $targets Сведения.
	 * @return list<array<string,mixed>>
	 */
	private static function missed( array $rows, array $targets ): array {
		$out = array();
		foreach ( $rows['blocks'] as $row ) {
			$target = self::target_of( $row, $targets );
			if ( $target && ! $target['hidden'] ) {
				$out[] = array(
					'type'  => 'block',
					'date'  => $row['date'],
					'block' => Blocks::occurrence( $row, $row['date'], null, $target ),
				);
			}
		}
		foreach ( array( 'node' => $rows['nodes'], 'item' => $rows['items'] ) as $type => $ids ) {
			foreach ( $ids as $id ) {
				$target = $targets[ $type ][ $id ] ?? null;
				if ( $target && ! $target['hidden'] ) {
					$out[] = array(
						'type'   => 'due',
						'date'   => $target['due_on'],
						'target' => $target,
					);
				}
			}
		}
		usort( $out, static fn( $a, $b ) => array( $a['date'], $a['type'] ) <=> array( $b['date'], $b['type'] ) );
		return $out;
	}

	/**
	 * «Не распределено»: задачи и подзадачи не «Готово» и не в архиве, у которых нет несделанного блока сегодня или
	 * позже либо оценка больше суммы длительностей их блоков; дела без будущего блока. Проект с «не показывать в
	 * календаре» не предлагается. Связь со строками разбора появится вместе с мастером (шаг 9.9): пока сначала дела
	 * в порядке плана, затем проекты в порядке главной.
	 *
	 * @param int      $user_id  Пользователь.
	 * @param string   $project  Фильтр: '' — всё, 'items' — только дела, число — один проект.
	 * @param string[] $statuses Статусы задач.
	 * @return array<string,mixed>
	 */
	public static function pool( int $user_id, string $project, array $statuses ): array {
		global $wpdb;
		$blocks   = Schema::table( 'blocks' );
		$items    = Schema::table( 'plan_items' );
		$today    = self::today();
		$statuses = array_values( array_intersect( Projects::STATUSES, $statuses ) );
		$statuses = $statuses ? $statuses : array( 'in_progress', 'none' );

		$planned = array();
		$future  = array();
		$rows    = $wpdb->get_results( $wpdb->prepare( 'SELECT ' . Blocks::COLS . " FROM $blocks WHERE user_id = %d", $user_id ), ARRAY_A );
		foreach ( array_map( array( Blocks::class, 'cast' ), $rows ? $rows : array() ) as $row ) {
			$key             = null !== $row['node_id'] ? 'n' . $row['node_id'] : 'i' . $row['item_id'];
			$planned[ $key ] = ( $planned[ $key ] ?? 0 ) + Blocks::total_duration( $row );
			if ( Blocks::is_open( $row, $today ) ) {
				$future[ $key ] = true;
			}
		}

		$out   = array(
			'today'    => $today,
			'items'    => array(),
			'projects' => array(),
		);
		$ranks = Plan_Sort::ranks( $user_id );

		if ( '' === $project || 'items' === $project ) {
			$list = $wpdb->get_results( $wpdb->prepare( "SELECT id, title, is_done, category_id, flag, due_on, estimate_min FROM $items WHERE user_id = %d AND node_id IS NULL AND is_done = 0 ORDER BY sector = '', position, id", $user_id ), ARRAY_A );
			foreach ( $list ? $list : array() as $row ) {
				if ( ! isset( $future[ 'i' . (int) $row['id'] ] ) ) {
					$item                = self::item_target( $row );
					$item['planned_min'] = $planned[ 'i' . $item['id'] ] ?? 0;
					$item['rank']        = $ranks['items'][ $item['id'] ]['rank'] ?? null;
					$item['sector']      = $ranks['items'][ $item['id'] ]['sector'] ?? '';
					unset( $item['hidden'], $item['kind'] );
					$out['items'][] = $item;
				}
			}
		}
		if ( 'items' === $project ) {
			return $out;
		}

		// Строки разбора — первыми, в порядке мастера (ТЗ, 11.3); остальные проекты — как в списке проектов.
		$visible = Projects::visible( $user_id );
		usort( $visible, static fn( $a, $b ) => ( $ranks['projects'][ $a['id'] ]['rank'] ?? PHP_INT_MAX ) <=> ( $ranks['projects'][ $b['id'] ]['rank'] ?? PHP_INT_MAX ) );
		foreach ( $visible as $p ) {
			if ( $p['calendar_off'] || ( '' !== $project && (int) $project !== $p['id'] ) ) {
				continue;
			}
			$map      = Nodes::project_rows( $p['id'] );
			$children = array();
			foreach ( $map as $row ) {
				if ( null !== $row['parent_id'] && ! $row['is_archived'] ) {
					$children[ $row['parent_id'] ][] = $row;
				}
			}
			$tasks = array();
			$dirs  = array();
			$dir_of = array();
			foreach ( $map as $row ) {
				if ( 1 === (int) $row['depth'] && ! $row['is_archived'] ) {
					$dirs[]                   = array(
						'id'    => $row['id'],
						'title' => $row['title'],
					);
				}
			}
			// Неявное направление «Общее» без заголовка: его задачи идут прямо под проектом (№ 719).
			if ( Nodes::implicit_id( $dirs ) ) {
				$dirs = array();
			}
			$walk  = static function ( int $parent ) use ( &$walk, &$tasks, $children, $statuses, $planned, $future, &$dir_of ): void {
				$list = $children[ $parent ] ?? array();
				usort( $list, static fn( $a, $b ) => array( $a['position'], $a['id'] ) <=> array( $b['position'], $b['id'] ) );
				foreach ( $list as $row ) {
					$status = in_array( $row['status'], Projects::STATUSES, true ) ? $row['status'] : 'none';
					if ( 1 === (int) $row['depth'] ) {
						$dir_of[ $row['id'] ] = $row['id'];
					} elseif ( isset( $dir_of[ $row['parent_id'] ] ) ) {
						$dir_of[ $row['id'] ] = $dir_of[ $row['parent_id'] ];
					}
					$spent  = $planned[ 'n' . $row['id'] ] ?? 0;
					$more   = null !== $row['estimate_min'] && $row['estimate_min'] > $spent;
					if ( $row['depth'] >= 2 && 'done' !== $status && in_array( $status, $statuses, true ) && ( ! isset( $future[ 'n' . $row['id'] ] ) || $more ) ) {
						$tasks[] = array(
							'id'           => $row['id'],
							'parent_id'    => $row['parent_id'],
							'dir_id'       => $dir_of[ $row['id'] ] ?? null,
							'depth'        => $row['depth'],
							'title'        => $row['title'],
							'url'          => Nodes::url( $row ),
							'status'       => $status,
							'flag'         => in_array( $row['flag'], Nodes::FLAGS, true ) ? $row['flag'] : 'none',
							'due_on'       => $row['due_on'],
							'estimate_min' => $row['estimate_min'],
							'planned_min'  => $spent,
							'left_min'     => $more ? $row['estimate_min'] - $spent : null,
						);
					}
					$walk( $row['id'] );
				}
			};
			$walk( $p['id'] );
			if ( $tasks ) {
				$out['projects'][] = array(
					'id'          => $p['id'],
					'title'       => $p['title'],
					'url'         => $p['url'],
					'category_id' => $p['category_id'],
					'status'      => $p['color'] ?? 'none',
					'dirs'        => $dirs,
					'tasks'       => $tasks,
					'rank'        => $ranks['projects'][ $p['id'] ]['rank'] ?? null,
					'sector'      => $ranks['projects'][ $p['id'] ]['sector'] ?? '',
					'picked'      => $ranks['projects'][ $p['id'] ]['picked'] ?? array(),
				);
			}
		}
		return $out;
	}
}
