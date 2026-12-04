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
	public const DESC_MAX  = 20000;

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

		$rows = $wpdb->get_results( $wpdb->prepare( "SELECT id, title, description_html, sector, is_done, position, due_on, estimate_min, category_id, flag FROM $items WHERE user_id = %d AND node_id IS NULL ORDER BY position, id", $user_id ), ARRAY_A );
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
	 * @param list<array<string,mixed>>|mixed $batch   Дела: title, sector, flag (none, important, urgent; необязательно), steps.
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
			// Пустой сектор — дело вне разбора (ТЗ, 11.2): так добавляют календарь и главная, мастер ставит сектор сам.
			$sector = (string) ( $entry['sector'] ?? '' );
			if ( '' !== $sector && ! in_array( $sector, self::SECTORS, true ) ) {
				return Db::bad( 'office_bad_plan', 'Неизвестный сектор дела.' );
			}
			$flag = self::flag_value( $entry['flag'] ?? null );
			if ( false === $flag ) {
				return Db::bad( 'office_bad_plan', 'Метка дела: важное или важное и срочное.' );
			}
			$description_html = self::clean_desc( $entry['description_html'] ?? null );
			if ( false === $description_html ) {
				return Db::bad( 'office_bad_plan', 'Описание дела слишком длинное.' );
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
			$clean[] = compact( 'title', 'description_html', 'sector', 'flag', 'steps' );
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
								'user_id'          => $user_id,
								'title'            => $entry['title'],
								'description_html' => '' !== $entry['description_html'] ? $entry['description_html'] : null,
								'sector'           => $entry['sector'],
								'flag'             => $entry['flag'],
								'position'         => $pos++,
								'created_at'       => $now,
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
	 * Правка дела: отметка, название, метка, срок, оценка, категория. Закрытое дело закрывает и свои блоки календаря.
	 *
	 * @param int                 $user_id Пользователь.
	 * @param int                 $id      Дело.
	 * @param array<string,mixed> $fields  `done` (bool), `title` (строка), `flag` (none, important, urgent); `due_on`, `estimate_min`, `category_id` (null — очистить).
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
		if ( array_key_exists( 'flag', $fields ) ) {
			$flag = self::flag_value( $fields['flag'] );
			if ( false === $flag ) {
				return Db::bad( 'office_bad_plan', 'Метка дела: важное или важное и срочное.' );
			}
			$data['flag'] = $flag;
			$format[]     = '%s';
		}
		if ( array_key_exists( 'description_html', $fields ) ) {
			$desc = self::clean_desc( $fields['description_html'] );
			if ( false === $desc ) {
				return Db::bad( 'office_bad_plan', 'Описание дела слишком длинное.' );
			}
			$data['description_html'] = '' !== $desc ? $desc : null;
			$format[]                 = '%s';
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
		$old    = (string) $wpdb->get_var( $wpdb->prepare( "SELECT title FROM $items WHERE id = %d", $id ) );
		$linked = '' !== Step_Links::ref_of_item( $user_id, $id );
		if ( $linked && isset( $data['title'] ) && $data['title'] !== $old && Text::length( $data['title'] ) > Step_Links::TITLE_MAX ) {
			return Db::bad( 'office_bad_plan', sprintf( 'Название дела из «Пути к цели»: от 1 до %d символов.', Step_Links::TITLE_MAX ) );
		}
		if ( false === $wpdb->update( $items, $data, array( 'id' => $id ), $format, array( '%d' ) ) ) {
			return Rest\Base::db_error();
		}
		if ( ! $was && ! empty( $data['is_done'] ) ) {
			Blocks::close_target( 'item', $id );
		}
		if ( $linked ) {
			$pushed = Step_Links::push_item(
				$user_id,
				$id,
				isset( $data['title'] ) && $data['title'] !== $old ? $data['title'] : null,
				array_key_exists( 'is_done', $data ) && (bool) $data['is_done'] !== $was ? (bool) $data['is_done'] : null
			);
			if ( is_wp_error( $pushed ) ) {
				return $pushed;
			}
		}
		$row = $wpdb->get_row( $wpdb->prepare( "SELECT title, description_html, is_done, due_on, estimate_min, category_id, flag FROM $items WHERE id = %d", $id ), ARRAY_A );
		return array(
			'id'    => $id,
			'title' => (string) ( $row['title'] ?? '' ),
			'done'  => (bool) (int) ( $row['is_done'] ?? 0 ),
		) + self::plan_shape( (array) $row );
	}

	/**
	 * Метка дела от клиента: null — без метки, false — недопустимое значение.
	 *
	 * @param mixed $value `none`, `important`, `urgent`, null или пустая строка.
	 * @return string|null|false
	 */
	private static function flag_value( mixed $value ) {
		if ( null === $value || '' === $value || 'none' === $value ) {
			return null;
		}
		return is_string( $value ) && in_array( $value, Nodes::FLAGS, true ) ? $value : false;
	}

	/**
	 * Поля календаря дела для ответа.
	 *
	 * @param array<string,mixed> $row Строка plan_items.
	 * @return array{due_on:?string,estimate_min:?int,category_id:?int,flag:string}
	 */
	/**
	 * Очищает HTML описания своего дела; пустой текст даёт '', превышение лимита — false.
	 *
	 * @param mixed $raw HTML от клиента.
	 * @return string|false
	 */
	private static function clean_desc( mixed $raw ) {
		if ( null === $raw || '' === $raw ) {
			return '';
		}
		if ( ! is_string( $raw ) ) {
			return false;
		}
		$html = Sanitizer::clean( $raw );
		if ( '' === trim( Sanitizer::to_text( $html ) ) ) {
			return '';
		}
		return strlen( $html ) > self::DESC_MAX ? false : $html;
	}

	private static function plan_shape( array $row ): array {
		return array(
			'description_html' => (string) ( $row['description_html'] ?? '' ),
			'flag'             => in_array( $row['flag'] ?? null, Nodes::FLAGS, true ) ? $row['flag'] : 'none',
			'due_on'           => empty( $row['due_on'] ) ? null : (string) $row['due_on'],
			'estimate_min'     => null === ( $row['estimate_min'] ?? null ) ? null : (int) $row['estimate_min'],
			'category_id'      => null === ( $row['category_id'] ?? null ) ? null : (int) $row['category_id'],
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
				$rows = $wpdb->get_results( $wpdb->prepare( "SELECT id, position FROM $items WHERE user_id = %d AND node_id IS NULL AND id IN (" . Db::ids( $given ) . ') FOR UPDATE', $user_id ), ARRAY_A );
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
		$ids   = array_map( 'intval', (array) $wpdb->get_col( $wpdb->prepare( "SELECT id FROM $items WHERE user_id = %d AND node_id IS NULL AND is_done = 1", $user_id ) ) );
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
		return (bool) $wpdb->get_var( $wpdb->prepare( "SELECT id FROM $items WHERE id = %d AND user_id = %d AND node_id IS NULL", $id, $user_id ) );
	}

	/**
	 * Удаляет дела, их шаги и блоки календаря одной транзакцией.
	 *
	 * @param int[] $ids Дела.
	 * @return true|\WP_Error
	 */
	public static function remove( array $ids ) {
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
