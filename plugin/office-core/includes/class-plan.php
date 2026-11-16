<?php
/**
 * Живой план дел: сквозной список владелицы вне проектов (шаг 7.5).
 *
 * @package Office\Core
 */

namespace Office\Core;

defined( 'ABSPATH' ) || exit;

// phpcs:disable WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared, WordPress.DB.PreparedSQL.NotPrepared -- свои таблицы, имена из Schema::table(), списки id приведены к int.

/**
 * Дело плана: название, сектор матрицы, отметка и шаги. С шага 9.2 у дела есть срок, оценка и категория календаря
 * (DECISIONS № 413, 415, 451); учёта времени и истории нет.
 * План личный: все выборки и правки ограничены пользователем, чужое дело отвечает как несуществующее.
 */
final class Plan {

	public const SECTORS   = array( 'do', 'quick', 'plan', 'drop' );
	public const TITLE_MAX = 255;
	public const STEP_MAX  = 1000;
	public const STEPS_MAX = 60;
	public const BATCH_MAX = 15;
	public const MAX_ITEMS = 200;

	/**
	 * План пользователя по порядку.
	 *
	 * @param int $user_id Пользователь.
	 * @return list<array<string,mixed>>
	 */
	public static function for_user( int $user_id ): array {
		global $wpdb;
		$items = Schema::table( 'plan_items' );
		$steps = Schema::table( 'plan_steps' );

		$rows = $wpdb->get_results( $wpdb->prepare( "SELECT id, title, sector, is_done, position, due_on, estimate_min, category_id FROM $items WHERE user_id = %d ORDER BY position, id", $user_id ), ARRAY_A );
		if ( ! $rows ) {
			return array();
		}
		$ids  = array_map( static fn( $r ) => (int) $r['id'], $rows );
		$by   = array();
		$list = $wpdb->get_results( 'SELECT id, item_id, text, is_done FROM ' . $steps . ' WHERE item_id IN (' . Db::ids( $ids ) . ') ORDER BY position, id', ARRAY_A );
		foreach ( $list ? $list : array() as $step ) {
			$by[ (int) $step['item_id'] ][] = array(
				'id'   => (int) $step['id'],
				'text' => (string) $step['text'],
				'done' => (bool) (int) $step['is_done'],
			);
		}
		return array_map(
			static fn( $r ) => array(
				'id'       => (int) $r['id'],
				'title'    => (string) $r['title'],
				'sector'   => in_array( $r['sector'], self::SECTORS, true ) ? $r['sector'] : 'plan',
				'done'     => (bool) (int) $r['is_done'],
				'position' => (int) $r['position'],
				'steps'    => $by[ (int) $r['id'] ] ?? array(),
			) + self::plan_shape( $r ),
			$rows
		);
	}

	/**
	 * Добавляет дела в конец плана одной транзакцией.
	 *
	 * @param int                             $user_id Пользователь.
	 * @param list<array<string,mixed>>|mixed $batch   Дела: title, sector, steps.
	 * @return list<array<string,mixed>>|\WP_Error План после добавления.
	 */
	public static function add( int $user_id, mixed $batch ) {
		if ( ! is_array( $batch ) || ! $batch || count( $batch ) > self::BATCH_MAX ) {
			return Db::bad( 'office_bad_plan', sprintf( 'За один раз можно добавить от 1 до %d дел.', self::BATCH_MAX ) );
		}

		$clean = array();
		foreach ( $batch as $entry ) {
			$entry = is_array( $entry ) ? $entry : array();
			$title = Text::line( $entry['title'] ?? '' );
			if ( '' === $title || Text::length( $title ) > self::TITLE_MAX ) {
				return Db::bad( 'office_bad_plan', sprintf( 'Название дела: от 1 до %d символов.', self::TITLE_MAX ) );
			}
			$sector = (string) ( $entry['sector'] ?? '' );
			if ( ! in_array( $sector, self::SECTORS, true ) ) {
				return Db::bad( 'office_bad_plan', 'Неизвестный сектор дела.' );
			}
			$steps = array();
			foreach ( is_array( $entry['steps'] ?? null ) ? $entry['steps'] : array() as $step ) {
				$text = Text::line( $step );
				if ( '' === $text ) {
					continue;
				}
				if ( Text::length( $text ) > self::STEP_MAX ) {
					return Db::bad( 'office_bad_plan', sprintf( 'Шаг: не длиннее %d символов.', self::STEP_MAX ) );
				}
				$steps[] = $text;
			}
			if ( count( $steps ) > self::STEPS_MAX ) {
				return Db::bad( 'office_bad_plan', sprintf( 'У дела не больше %d шагов.', self::STEPS_MAX ) );
			}
			$clean[] = compact( 'title', 'sector', 'steps' );
		}

		global $wpdb;
		$items = Schema::table( 'plan_items' );
		$steps = Schema::table( 'plan_steps' );

		$result = Db::transaction(
			static function () use ( $wpdb, $items, $steps, $user_id, $clean ) {
				// Блокировка строк пользователя: два одновременных запроса не обойдут общий предел.
				$have = count( (array) $wpdb->get_col( $wpdb->prepare( "SELECT id FROM $items WHERE user_id = %d FOR UPDATE", $user_id ) ) );
				if ( $have + count( $clean ) > self::MAX_ITEMS ) {
					return Db::conflict( 'office_too_many', sprintf( 'В плане не больше %d дел. Убери выполненные.', self::MAX_ITEMS ) );
				}
				$pos = 1 + (int) $wpdb->get_var( $wpdb->prepare( "SELECT COALESCE(MAX(position), 0) FROM $items WHERE user_id = %d", $user_id ) );
				$now = Schema::now();
				foreach ( $clean as $entry ) {
					Db::ok(
						$wpdb->insert(
							$items,
							array(
								'user_id'    => $user_id,
								'title'      => $entry['title'],
								'sector'     => $entry['sector'],
								'position'   => $pos++,
								'created_at' => $now,
							)
						)
					);
					$item_id = (int) $wpdb->insert_id;
					foreach ( $entry['steps'] as $i => $text ) {
						Db::ok(
							$wpdb->insert(
								$steps,
								array(
									'item_id'  => $item_id,
									'text'     => $text,
									'position' => $i + 1,
								)
							)
						);
					}
				}
				return true;
			}
		);
		return is_wp_error( $result ) ? $result : self::for_user( $user_id );
	}

	/**
	 * Правка дела: отметка, название, срок, оценка, категория. Закрытое дело закрывает и свои блоки календаря.
	 *
	 * @param int                 $user_id Пользователь.
	 * @param int                 $id      Дело.
	 * @param array<string,mixed> $fields  `done` (bool), `title` (строка); `due_on`, `estimate_min`, `category_id` (null — очистить).
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function update( int $user_id, int $id, array $fields ) {
		$data   = array();
		$format = array();
		if ( array_key_exists( 'title', $fields ) ) {
			$title = Text::line( $fields['title'] );
			if ( '' === $title || Text::length( $title ) > self::TITLE_MAX ) {
				return Db::bad( 'office_bad_plan', sprintf( 'Название дела: от 1 до %d символов.', self::TITLE_MAX ) );
			}
			$data['title'] = $title;
			$format[]      = '%s';
		}
		if ( array_key_exists( 'done', $fields ) ) {
			$data['is_done'] = $fields['done'] ? 1 : 0;
			$format[]        = '%d';
		}
		if ( array_key_exists( 'due_on', $fields ) ) {
			$due = null === $fields['due_on'] || '' === $fields['due_on'] ? null : Calendar::date( $fields['due_on'] );
			if ( null === $due && null !== $fields['due_on'] && '' !== $fields['due_on'] ) {
				return Db::bad( 'office_bad_date', 'Срок: нужна дата.' );
			}
			$data['due_on'] = $due;
			$format[]       = '%s';
		}
		if ( array_key_exists( 'estimate_min', $fields ) ) {
			$estimate = null === $fields['estimate_min'] ? null : (int) $fields['estimate_min'];
			if ( null !== $estimate && ( $estimate < Nodes::ESTIMATE_MIN || $estimate > Nodes::ESTIMATE_MAX ) ) {
				return Db::bad( 'office_bad_estimate', sprintf( 'Оценка: от %d минут до %d часов.', Nodes::ESTIMATE_MIN, Nodes::ESTIMATE_MAX / 60 ) );
			}
			$data['estimate_min'] = $estimate;
			$format[]             = '%d';
		}
		if ( array_key_exists( 'category_id', $fields ) ) {
			$category = null === $fields['category_id'] ? null : (int) $fields['category_id'];
			if ( null !== $category && ! Categories::exists( $category ) ) {
				return Db::bad( 'office_bad_category', 'Такой категории нет. Обнови страницу.' );
			}
			$data['category_id'] = $category;
			$format[]            = '%d';
		}
		if ( ! $data ) {
			return Db::bad( 'office_bad_plan', 'Нечего сохранять.' );
		}
		if ( ! self::owns( $user_id, $id ) ) {
			return Rest\Base::not_found( 'Дело не найдено. Обнови страницу.' );
		}
		global $wpdb;
		$items = Schema::table( 'plan_items' );
		$was   = (bool) (int) $wpdb->get_var( $wpdb->prepare( "SELECT is_done FROM $items WHERE id = %d", $id ) );
		if ( false === $wpdb->update( $items, $data, array( 'id' => $id ), $format, array( '%d' ) ) ) {
			return Rest\Base::db_error();
		}
		if ( ! $was && ! empty( $data['is_done'] ) ) {
			Blocks::close_target( 'item', $id );
		}
		$row = $wpdb->get_row( $wpdb->prepare( "SELECT title, is_done, due_on, estimate_min, category_id FROM $items WHERE id = %d", $id ), ARRAY_A );
		return array(
			'id'    => $id,
			'title' => (string) ( $row['title'] ?? '' ),
			'done'  => (bool) (int) ( $row['is_done'] ?? 0 ),
		) + self::plan_shape( (array) $row );
	}

	/**
	 * Поля календаря дела для ответа.
	 *
	 * @param array<string,mixed> $row Строка plan_items.
	 * @return array{due_on:?string,estimate_min:?int,category_id:?int}
	 */
	private static function plan_shape( array $row ): array {
		return array(
			'due_on'       => empty( $row['due_on'] ) ? null : (string) $row['due_on'],
			'estimate_min' => null === ( $row['estimate_min'] ?? null ) ? null : (int) $row['estimate_min'],
			'category_id'  => null === ( $row['category_id'] ?? null ) ? null : (int) $row['category_id'],
		);
	}

	/**
	 * Порядок: приходит часть плана (например, один из двух списков) в новом порядке. Дела занимают те же места,
	 * что занимали, но между собой по порядку списка; остальные дела не двигаются. Чужое или исчезнувшее дело — 409.
	 * С `move` одно из присланных дел заодно меняет сектор, то есть переходит между «Что делать» и «Можно отложить»:
	 * присылается список назначения вместе с ним, всё в одной транзакции.
	 *
	 * @param int                      $user_id Пользователь.
	 * @param int[]                    $ids     Дела в новом порядке.
	 * @param array<string,mixed>|null $move    `id` и `sector` переносимого дела или null.
	 * @return array{ids:list<int>}|\WP_Error
	 */
	public static function reorder( int $user_id, array $ids, ?array $move = null ) {
		$given = array_values( array_map( 'intval', $ids ) );
		if ( ! $given || count( $given ) > self::MAX_ITEMS || count( array_unique( $given ) ) !== count( $given ) ) {
			return Db::bad( 'office_bad_plan', 'Порядок: список дел без повторов.' );
		}
		$moved  = 0;
		$sector = '';
		if ( null !== $move ) {
			$moved  = (int) ( $move['id'] ?? 0 );
			$sector = (string) ( $move['sector'] ?? '' );
			if ( ! in_array( $moved, $given, true ) || ! in_array( $sector, self::SECTORS, true ) ) {
				return Db::bad( 'office_bad_plan', 'Перенос: дело должно быть в списке, сектор из известных.' );
			}
		}

		global $wpdb;
		$items = Schema::table( 'plan_items' );

		return Db::transaction(
			static function () use ( $wpdb, $items, $user_id, $given, $moved, $sector ) {
				$rows = $wpdb->get_results( $wpdb->prepare( "SELECT id, position FROM $items WHERE user_id = %d AND id IN (" . Db::ids( $given ) . ') FOR UPDATE', $user_id ), ARRAY_A );
				if ( count( (array) $rows ) !== count( $given ) ) {
					return Db::conflict( 'office_stale', 'План изменился. Обнови страницу.' );
				}
				$places = array_map( static fn( $r ) => (int) $r['position'], $rows );
				sort( $places );
				foreach ( $given as $i => $id ) {
					Db::ok( $wpdb->update( $items, array( 'position' => $places[ $i ] ), array( 'id' => $id ), array( '%d' ), array( '%d' ) ) );
				}
				if ( $moved ) {
					Db::ok( $wpdb->update( $items, array( 'sector' => $sector ), array( 'id' => $moved ), array( '%s' ), array( '%d' ) ) );
				}
				return array( 'ids' => $given );
			}
		);
	}

	/**
	 * Добавляет шаг в конец дела.
	 *
	 * @param int   $user_id Пользователь.
	 * @param int   $item_id Дело.
	 * @param mixed $text    Текст шага.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function add_step( int $user_id, int $item_id, mixed $text ) {
		$text = Text::line( $text );
		if ( '' === $text || Text::length( $text ) > self::STEP_MAX ) {
			return Db::bad( 'office_bad_plan', sprintf( 'Шаг: от 1 до %d символов.', self::STEP_MAX ) );
		}
		if ( ! self::owns( $user_id, $item_id ) ) {
			return Rest\Base::not_found( 'Дело не найдено. Обнови страницу.' );
		}

		global $wpdb;
		$items = Schema::table( 'plan_items' );
		$steps = Schema::table( 'plan_steps' );

		return Db::transaction(
			static function () use ( $wpdb, $items, $steps, $user_id, $item_id, $text ) {
				// Блокировка дела: два одновременных запроса не обойдут предел шагов.
				if ( ! $wpdb->get_var( $wpdb->prepare( "SELECT id FROM $items WHERE id = %d AND user_id = %d FOR UPDATE", $item_id, $user_id ) ) ) {
					return Rest\Base::not_found( 'Дело не найдено. Обнови страницу.' );
				}
				$stat = $wpdb->get_row( $wpdb->prepare( "SELECT COUNT(*) AS n, COALESCE(MAX(position), 0) AS last FROM $steps WHERE item_id = %d", $item_id ), ARRAY_A );
				if ( (int) ( $stat['n'] ?? 0 ) >= self::STEPS_MAX ) {
					return Db::conflict( 'office_too_many', sprintf( 'У дела не больше %d шагов.', self::STEPS_MAX ) );
				}
				Db::ok(
					$wpdb->insert(
						$steps,
						array(
							'item_id'  => $item_id,
							'text'     => $text,
							'position' => 1 + (int) ( $stat['last'] ?? 0 ),
						)
					)
				);
				return array(
					'id'   => (int) $wpdb->insert_id,
					'text' => $text,
					'done' => false,
				);
			}
		);
	}

	/**
	 * Порядок шагов одного дела: приходит весь список или его часть в новом порядке. Шаги занимают те же места,
	 * что занимали, но между собой по порядку списка; остальные шаги не двигаются. Чужой или исчезнувший шаг — 409.
	 *
	 * @param int   $user_id Пользователь.
	 * @param int   $item_id Дело.
	 * @param int[] $ids     Шаги дела в новом порядке.
	 * @return array{ids:list<int>}|\WP_Error
	 */
	public static function reorder_steps( int $user_id, int $item_id, array $ids ) {
		$given = array_values( array_map( 'intval', $ids ) );
		if ( ! $given || count( $given ) > self::STEPS_MAX || count( array_unique( $given ) ) !== count( $given ) || min( $given ) < 1 ) {
			return Db::bad( 'office_bad_plan', 'Порядок шагов: список без повторов, не больше ' . self::STEPS_MAX . '.' );
		}
		if ( ! self::owns( $user_id, $item_id ) ) {
			return Rest\Base::not_found( 'Дело не найдено. Обнови страницу.' );
		}

		global $wpdb;
		$steps = Schema::table( 'plan_steps' );

		return Db::transaction(
			static function () use ( $wpdb, $steps, $item_id, $given ) {
				$rows = $wpdb->get_results( $wpdb->prepare( "SELECT id, position FROM $steps WHERE item_id = %d AND id IN (" . Db::ids( $given ) . ') FOR UPDATE', $item_id ), ARRAY_A );
				if ( count( (array) $rows ) !== count( $given ) ) {
					return Db::conflict( 'office_stale', 'Шаги изменились. Обнови страницу.' );
				}
				$places = array_map( static fn( $r ) => (int) $r['position'], $rows );
				sort( $places );
				foreach ( $given as $i => $id ) {
					Db::ok( $wpdb->update( $steps, array( 'position' => $places[ $i ] ), array( 'id' => $id ), array( '%d' ), array( '%d' ) ) );
				}
				return array( 'ids' => $given );
			}
		);
	}

	/**
	 * Правка шага: отметка и/или текст.
	 *
	 * @param int                 $user_id Пользователь.
	 * @param int                 $id      Шаг.
	 * @param array<string,mixed> $fields  `done` (bool) и/или `text` (строка).
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function update_step( int $user_id, int $id, array $fields ) {
		$data   = array();
		$format = array();
		if ( array_key_exists( 'text', $fields ) ) {
			$text = Text::line( $fields['text'] );
			if ( '' === $text || Text::length( $text ) > self::STEP_MAX ) {
				return Db::bad( 'office_bad_plan', sprintf( 'Шаг: от 1 до %d символов.', self::STEP_MAX ) );
			}
			$data['text'] = $text;
			$format[]     = '%s';
		}
		if ( array_key_exists( 'done', $fields ) ) {
			$data['is_done'] = $fields['done'] ? 1 : 0;
			$format[]        = '%d';
		}
		if ( ! $data ) {
			return Db::bad( 'office_bad_plan', 'Нужен текст или отметка.' );
		}
		if ( ! self::owns_step( $user_id, $id ) ) {
			return Rest\Base::not_found( 'Шаг не найден. Обнови страницу.' );
		}
		global $wpdb;
		$steps = Schema::table( 'plan_steps' );
		if ( false === $wpdb->update( $steps, $data, array( 'id' => $id ), $format, array( '%d' ) ) ) {
			return Rest\Base::db_error();
		}
		$row = $wpdb->get_row( $wpdb->prepare( "SELECT text, is_done FROM $steps WHERE id = %d", $id ), ARRAY_A );
		return array(
			'id'   => $id,
			'text' => (string) ( $row['text'] ?? '' ),
			'done' => (bool) (int) ( $row['is_done'] ?? 0 ),
		);
	}

	/**
	 * Убирает шаг.
	 *
	 * @param int $user_id Пользователь.
	 * @param int $id      Шаг.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function delete_step( int $user_id, int $id ) {
		if ( ! self::owns_step( $user_id, $id ) ) {
			return Rest\Base::not_found( 'Шаг не найден. Обнови страницу.' );
		}
		global $wpdb;
		if ( false === $wpdb->delete( Schema::table( 'plan_steps' ), array( 'id' => $id ), array( '%d' ) ) ) {
			return Rest\Base::db_error();
		}
		return array(
			'deleted' => true,
			'id'      => $id,
		);
	}

	/**
	 * Удаляет дело с шагами.
	 *
	 * @param int $user_id Пользователь.
	 * @param int $id      Дело.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function delete( int $user_id, int $id ) {
		if ( ! self::owns( $user_id, $id ) ) {
			return Rest\Base::not_found( 'Дело не найдено. Обнови страницу.' );
		}
		$result = self::remove( array( $id ) );
		return is_wp_error( $result ) ? $result : array(
			'deleted' => true,
			'id'      => $id,
		);
	}

	/**
	 * Убирает выполненные дела.
	 *
	 * @param int $user_id Пользователь.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function clear_done( int $user_id ) {
		global $wpdb;
		$items = Schema::table( 'plan_items' );
		$ids   = array_map( 'intval', (array) $wpdb->get_col( $wpdb->prepare( "SELECT id FROM $items WHERE user_id = %d AND is_done = 1", $user_id ) ) );
		if ( $ids ) {
			$result = self::remove( $ids );
			if ( is_wp_error( $result ) ) {
				return $result;
			}
		}
		return array( 'deleted' => $ids );
	}

	/**
	 * Дело принадлежит пользователю.
	 *
	 * @param int $user_id Пользователь.
	 * @param int $id      Дело.
	 */
	private static function owns( int $user_id, int $id ): bool {
		global $wpdb;
		$items = Schema::table( 'plan_items' );
		return (bool) $wpdb->get_var( $wpdb->prepare( "SELECT id FROM $items WHERE id = %d AND user_id = %d", $id, $user_id ) );
	}

	/**
	 * Шаг принадлежит делу пользователя.
	 *
	 * @param int $user_id Пользователь.
	 * @param int $id      Шаг.
	 */
	private static function owns_step( int $user_id, int $id ): bool {
		global $wpdb;
		$items = Schema::table( 'plan_items' );
		$steps = Schema::table( 'plan_steps' );
		return (bool) $wpdb->get_var( $wpdb->prepare( "SELECT s.id FROM $steps s JOIN $items i ON i.id = s.item_id WHERE s.id = %d AND i.user_id = %d", $id, $user_id ) );
	}

	/**
	 * Удаляет дела, их шаги и блоки календаря одной транзакцией.
	 *
	 * @param int[] $ids Дела.
	 * @return true|\WP_Error
	 */
	private static function remove( array $ids ) {
		global $wpdb;
		$items = Schema::table( 'plan_items' );
		$steps = Schema::table( 'plan_steps' );
		$list  = Db::ids( $ids );
		return Db::transaction(
			static function () use ( $wpdb, $items, $steps, $list, $ids ) {
				// Блоки календаря удалённого дела уходят вместе с ним (ТЗ, 11.2).
				Blocks::delete_for( 'item_id', $ids );
				Db::ok( $wpdb->query( "DELETE FROM $steps WHERE item_id IN ($list)" ) );
				Db::ok( $wpdb->query( "DELETE FROM $items WHERE id IN ($list)" ) );
				return true;
			}
		);
	}
}
