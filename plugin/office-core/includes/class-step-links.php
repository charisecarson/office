<?php
/**
 * Связь шагов «Пути к цели» и задач/публикаций «Маркетинга» с делами календаря («своё дело» без проекта).
 *
 * @package Office\Core
 */

namespace Office\Core;

defined( 'ABSPATH' ) || exit;

/**
 * Связь хранится одним полем `plan_items.step_ref`:
 *   - «Путь к цели»: «<проект>.<этап>.<шаг>[@<суффикс>]»;
 *   - «Маркетинг»:
 *       - публикация: «<проект>.pm:p:<post_id>[@<суффикс>]»;
 *       - своя задача дня: «<проект>.pm:t:<ГГГГММДД>:<task_id>[@<суффикс>]»;
 *       - автозадача дня: «<проект>.pm:a:<ГГГГММДД>:<post|m1|m7>:<post_id>[@<суффикс>]».
 * У одного пользователя на одну сущность не больше одного дела (уникальный индекс user_step); несколько блоков календаря
 * ставятся на это дело. Адрес, проект и раздел для календаря читаются живыми (`context`), в делах не хранятся.
 */
final class Step_Links {

	public const PAGE      = 'goal-path';
	public const TITLE_MAX = 200;

	/**
	 * Базовые страницы «Пути к цели» (для обратной совместимости).
	 */
	public const PAGES = array(
		'goal-path'   => '',
		'goal-path-2' => '@2',
	);

	/**
	 * Подходит ли ключ страницы для «Пути к цели» (goal-path, goal-path-2 или динамический goal-path-<id>).
	 *
	 * @param string $page Ключ страницы.
	 */
	public static function is_goal_path_page( string $page ): bool {
		return 1 === preg_match( '/^goal-path(?:-[a-z0-9]{1,30})?\z/D', $page );
	}

	/**
	 * Подходит ли ключ страницы для «Маркетинга» (promo или динамический promo-<id>).
	 *
	 * @param string $page Ключ страницы.
	 */
	public static function is_promo_page( string $page ): bool {
		return 1 === preg_match( '/^promo(?:-[a-z0-9]{1,30})?\z/D', $page );
	}

	/**
	 * Подходит ли ключ страницы для связей с календарём (очистка и удаление страницы).
	 *
	 * @param string $page Ключ страницы.
	 */
	public static function is_page( string $page ): bool {
		return self::is_goal_path_page( $page ) || self::is_promo_page( $page );
	}

	/**
	 * Ссылка для шага «Пути к цели».
	 *
	 * @param int    $project_id Проект.
	 * @param string $stage      Этап.
	 * @param string $step       Шаг.
	 * @param string $page       Ключ страницы.
	 */
	public static function ref( int $project_id, string $stage, string $step, string $page = self::PAGE ): string {
		$suffix = str_starts_with( $page, 'goal-path-' ) ? '@' . substr( $page, 10 ) : '';
		return $project_id . '.' . $stage . '.' . $step . $suffix;
	}

	/**
	 * Ссылка для элемента «Маркетинга» (p — публикация, t — своя задача дня, a — автозадача дня).
	 *
	 * @param int    $project_id Проект.
	 * @param string $kind       Вид: p, t или a.
	 * @param string $body       Часть после pm:<kind>: (post_id, YYYYMMDD:task_id или YYYYMMDD:auto_kind:post_id).
	 * @param string $page       Ключ страницы (promo или promo-<id>).
	 */
	public static function promo_ref( int $project_id, string $kind, string $body, string $page = 'promo' ): string {
		$suffix = str_starts_with( $page, 'promo-' ) ? '@' . substr( $page, 6 ) : '';
		return $project_id . '.pm:' . $kind . ':' . $body . $suffix;
	}

	/**
	 * Разбор ссылки «Пути к цели»; null — ссылка не того вида.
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
	 * Разбор ссылки «Маркетинга»; null — ссылка не того вида.
	 *
	 * @param string $ref Ссылка.
	 * @return array<string,mixed>|null
	 */
	public static function parse_promo( string $ref ): ?array {
		if ( strlen( $ref ) > 64 ) {
			return null;
		}
		if ( 1 === preg_match( '/^([1-9][0-9]{0,9})\.pm:p:([a-z0-9][a-z0-9_-]{2,23})(?:@([a-z0-9-]{1,30}))?\z/D', $ref, $m ) ) {
			return array(
				'project_id' => (int) $m[1],
				'page'       => empty( $m[3] ) ? 'promo' : 'promo-' . $m[3],
				'kind'       => 'p',
				'plan_key'   => 'p:' . $m[2],
				'post_id'    => $m[2],
			);
		}
		if ( 1 === preg_match( '/^([1-9][0-9]{0,9})\.pm:t:(\d{8}):([a-zA-Z0-9_-]{1,24})(?:@([a-z0-9-]{1,30}))?\z/D', $ref, $m ) ) {
			$day = self::ymd_to_iso( $m[2] );
			if ( null === $day ) {
				return null;
			}
			return array(
				'project_id' => (int) $m[1],
				'page'       => empty( $m[4] ) ? 'promo' : 'promo-' . $m[4],
				'kind'       => 't',
				'plan_key'   => 't:' . $m[2] . ':' . $m[3],
				'ymd'        => $m[2],
				'day'        => $day,
				'task_id'    => $m[3],
			);
		}
		if ( 1 === preg_match( '/^([1-9][0-9]{0,9})\.pm:a:(\d{8}):(post|m1|m7):([a-z0-9][a-z0-9_-]{2,23})(?:@([a-z0-9-]{1,30}))?\z/D', $ref, $m ) ) {
			$day = self::ymd_to_iso( $m[2] );
			if ( null === $day ) {
				return null;
			}
			return array(
				'project_id' => (int) $m[1],
				'page'       => empty( $m[5] ) ? 'promo' : 'promo-' . $m[5],
				'kind'       => 'a',
				'plan_key'   => 'a:' . $m[2] . ':' . $m[3] . ':' . $m[4],
				'ymd'        => $m[2],
				'day'        => $day,
				'auto_kind'  => $m[3],
				'post_id'    => $m[4],
				'auto_key'   => $m[3] . ':' . $m[4],
			);
		}
		return null;
	}

	private static function ymd_to_iso( string $ymd ): ?string {
		$y = (int) substr( $ymd, 0, 4 );
		$m = (int) substr( $ymd, 4, 2 );
		$d = (int) substr( $ymd, 6, 2 );
		if ( $y < 2020 || $y > 2100 || ! checkdate( $m, $d, $y ) ) {
			return null;
		}
		return sprintf( '%04d-%02d-%02d', $y, $m, $d );
	}

	private static function iso_to_ymd( string $iso ): string {
		return str_replace( '-', '', $iso );
	}

	private static function field_json( int $page_id, string $field_key ): ?array {
		global $wpdb;
		$table = Schema::table( 'tool_values' );
		$raw   = $wpdb->get_var( $wpdb->prepare( "SELECT value FROM $table WHERE page_id = %d AND field_key = %s", $page_id, $field_key ) );
		$data  = is_string( $raw ) ? json_decode( $raw, true, 10 ) : null;
		return is_array( $data ) ? $data : null;
	}

	private static function promo_platform_name( int $page_id, string $pl_id ): string {
		if ( '' === $pl_id ) {
			return '';
		}
		$pl = self::field_json( $page_id, 'pl.' . $pl_id );
		return is_array( $pl ) && isset( $pl['n'] ) && is_string( $pl['n'] ) ? Text::line( $pl['n'] ) : '';
	}

	private static function promo_post_title( array $post, string $pl_name ): string {
		$topic = Text::line( (string) ( $post['t'] ?? '' ) );
		$full  = '' !== $pl_name ? $pl_name . ': ' . $topic : $topic;
		return mb_substr( $full, 0, self::TITLE_MAX );
	}

	private static function promo_auto_title( string $auto_kind, array $post, string $pl_name ): string {
		$topic = Text::line( (string) ( $post['t'] ?? '' ) );
		if ( 'post' === $auto_kind ) {
			$prefix = '' !== $pl_name ? 'Публикация (' . $pl_name . '): ' : 'Публикация: ';
		} else {
			$label  = 'm1' === $auto_kind ? 'D+1' : 'D+7';
			$prefix = '' !== $pl_name ? 'Замер (' . $label . ') · ' . $pl_name . ': ' : 'Замер (' . $label . '): ';
		}
		return mb_substr( $prefix . $topic, 0, self::TITLE_MAX );
	}

	/**
	 * Шаг страницы «Путь к цели»: JSON значения как массив; null — шага нет.
	 *
	 * @param int    $page_id Строка страницы.
	 * @param string $stage   Этап.
	 * @param string $step    Шаг.
	 * @return array<string,mixed>|null
	 */
	private static function step_value( int $page_id, string $stage, string $step ): ?array {
		$data = self::field_json( $page_id, 'step.' . $stage . '.' . $step );
		return is_array( $data ) && isset( $data['t'] ) && is_string( $data['t'] ) ? $data : null;
	}

	/**
	 * Шаг для планирования: проект не в архиве, страница включена, шаг есть.
	 *
	 * @param string $ref Ссылка.
	 * @return array{inst:array<string,mixed>,title:string,done:bool,done_msg:string}|\WP_Error
	 */
	private static function live( string $ref ) {
		$promo = self::parse_promo( $ref );
		if ( null !== $promo ) {
			return self::promo_live( $promo );
		}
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
			'inst'     => $inst,
			'title'    => Text::line( $step['t'] ),
			'done'     => ! empty( $step['d'] ),
			'done_msg' => 'Шаг уже выполнен: планировать нечего. Сними отметку, если он ещё в работе.',
		);
	}

	/**
	 * Элемент «Маркетинга» для планирования.
	 *
	 * @param array<string,mixed> $promo Результат parse_promo().
	 * @return array{inst:array<string,mixed>,title:string,done:bool,done_msg:string}|\WP_Error
	 */
	private static function promo_live( array $promo ) {
		$project = Nodes::row( $promo['project_id'] );
		if ( ! $project || 0 !== $project['depth'] ) {
			return Rest\Base::not_found( 'Проект не найден. Обнови страницу.' );
		}
		if ( Nodes::is_hidden( $project ) ) {
			return Db::conflict( 'office_archived', 'Проект в архиве. Сначала верни.' );
		}
		$inst = Tools::instance( $promo['project_id'], $promo['page'] );
		if ( ! $inst ) {
			return Rest\Base::not_found( 'Страница не найдена. Обнови страницу.' );
		}
		if ( 'p' === $promo['kind'] ) {
			$post = self::field_json( $inst['id'], 'post.' . $promo['post_id'] );
			if ( null === $post || ! isset( $post['t'] ) ) {
				return Rest\Base::not_found( 'Публикация не найдена. Обнови страницу.' );
			}
			$pl_name = self::promo_platform_name( $inst['id'], (string) ( $post['p'] ?? '' ) );
			return array(
				'inst'     => $inst,
				'title'    => self::promo_post_title( $post, $pl_name ),
				'done'     => 'pub' === ( $post['s'] ?? '' ),
				'done_msg' => 'Публикация уже отмечена как «Опубликовано».',
			);
		}
		if ( 't' === $promo['kind'] ) {
			$day = self::field_json( $inst['id'], 'day.' . $promo['day'] );
			$found = null;
			foreach ( (array) ( $day['t'] ?? array() ) as $task ) {
				if ( is_array( $task ) && (string) ( $task['id'] ?? '' ) === $promo['task_id'] ) {
					$found = $task;
					break;
				}
			}
			if ( null === $found ) {
				return Rest\Base::not_found( 'Задача дня не найдена. Обнови страницу.' );
			}
			return array(
				'inst'     => $inst,
				'title'    => mb_substr( Text::line( (string) ( $found['n'] ?? '' ) ), 0, self::TITLE_MAX ),
				'done'     => ! empty( $found['d'] ),
				'done_msg' => 'Задача уже выполнена: планировать нечего. Сними отметку, если она ещё в работе.',
			);
		}
		// Автозадача дня (post / m1 / m7).
		$post = self::field_json( $inst['id'], 'post.' . $promo['post_id'] );
		if ( null === $post || ! isset( $post['t'] ) ) {
			return Rest\Base::not_found( 'Публикация для автозадачи не найдена. Обнови страницу.' );
		}
		$pl_name = self::promo_platform_name( $inst['id'], (string) ( $post['p'] ?? '' ) );
		$day     = self::field_json( $inst['id'], 'day.' . $promo['day'] );
		$done    = in_array( $promo['auto_key'], (array) ( $day['a'] ?? array() ), true )
			|| ( 'post' === $promo['auto_kind'] && 'pub' === ( $post['s'] ?? '' ) );
		return array(
			'inst'     => $inst,
			'title'    => self::promo_auto_title( $promo['auto_kind'], $post, $pl_name ),
			'done'     => $done,
			'done_msg' => 'Задача уже выполнена: планировать нечего. Сними отметку, если она ещё в работе.',
		);
	}

	/**
	 * Дело пользователя для ссылки.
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
	 * Дело пользователя для шага/задачи: найденное или новое (без сектора, название и отметка из источника).
	 * Выполненное не планируется (409).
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
		if ( $live['done'] ) {
			return Db::conflict( 'office_step_done', $live['done_msg'] );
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
		$title = $live['title'];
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
	 * Ссылка дела пользователя на шаг или задачу инструмента; пустая строка — дело не связано.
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
	 * Шаг записан или удалён на странице «Путь к цели»: связанные дела повторяют название и отметку, дела удалённых шагов
	 * удаляются с блоками. Вызывается после записи значений, вне транзакции записи.
	 *
	 * @param array{project_id:int,key?:string} $inst    Страница проекта.
	 * @param array<string,?string>             $changes Что записано: ключ => значение или null (удалено).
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
	 * Запись или удаление данных на странице «Маркетинг»: синхронизирует связанные дела календаря (публикации и задачи дня).
	 *
	 * @param array{id:int,project_id:int,key?:string} $inst    Страница проекта.
	 * @param array<string,?string>                    $changes Что записано: ключ => значение или null.
	 */
	public static function sync_promo( array $inst, array $changes ): void {
		$touched_posts = array();
		$touched_days  = array();
		$touched_pls   = array();
		foreach ( $changes as $key => $value ) {
			$k = (string) $key;
			if ( 1 === preg_match( '/^post\.([a-z0-9][a-z0-9_-]{2,23})\z/D', $k, $m ) ) {
				$touched_posts[ $m[1] ] = null === $value ? null : json_decode( (string) $value, true, 10 );
			} elseif ( 1 === preg_match( '/^day\.(\d{4}-\d{2}-\d{2})\z/D', $k, $m ) ) {
				$touched_days[ $m[1] ] = null === $value ? null : json_decode( (string) $value, true, 10 );
			} elseif ( 1 === preg_match( '/^pl\.([a-z0-9][a-z0-9_-]{2,23})\z/D', $k, $m ) ) {
				$touched_pls[ $m[1] ] = true;
			}
		}
		if ( ! $touched_posts && ! $touched_days && ! $touched_pls ) {
			return;
		}
		global $wpdb;
		$items      = Schema::table( 'plan_items' );
		$project_id = (int) $inst['project_id'];
		$page_key   = (string) ( $inst['key'] ?? 'promo' );
		$page_id    = (int) $inst['id'];
		$rows       = $wpdb->get_results(
			$wpdb->prepare(
				"SELECT id, step_ref, title, is_done FROM $items WHERE step_ref LIKE %s",
				$wpdb->esc_like( $project_id . '.pm:' ) . '%'
			),
			ARRAY_A
		);
		if ( ! $rows ) {
			return;
		}
		$pl_cache   = array();
		$post_cache = array();
		$get_pl     = static function ( string $pl_id ) use ( $page_id, &$pl_cache ): string {
			if ( ! array_key_exists( $pl_id, $pl_cache ) ) {
				$pl_cache[ $pl_id ] = self::promo_platform_name( $page_id, $pl_id );
			}
			return $pl_cache[ $pl_id ];
		};
		$get_post   = static function ( string $post_id ) use ( $page_id, &$post_cache, $touched_posts ): ?array {
			if ( array_key_exists( $post_id, $touched_posts ) ) {
				return is_array( $touched_posts[ $post_id ] ) ? $touched_posts[ $post_id ] : null;
			}
			if ( ! array_key_exists( $post_id, $post_cache ) ) {
				$post_cache[ $post_id ] = self::field_json( $page_id, 'post.' . $post_id );
			}
			return $post_cache[ $post_id ];
		};
		$drop       = array();

		foreach ( $rows as $row ) {
			$parsed = self::parse_promo( (string) $row['step_ref'] );
			if ( null === $parsed || $parsed['page'] !== $page_key ) {
				continue;
			}
			$item_id = (int) $row['id'];
			if ( 'p' === $parsed['kind'] ) {
				$pid = $parsed['post_id'];
				if ( ! array_key_exists( $pid, $touched_posts ) && ! $touched_pls ) {
					continue;
				}
				$post = $get_post( $pid );
				if ( null === $post ) {
					$drop[] = $item_id;
					continue;
				}
				if ( ! array_key_exists( $pid, $touched_posts ) && ! isset( $touched_pls[ (string) ( $post['p'] ?? '' ) ] ) ) {
					continue;
				}
				$title = self::promo_post_title( $post, $get_pl( (string) ( $post['p'] ?? '' ) ) );
				if ( '' !== $title && $title !== $row['title'] ) {
					$wpdb->update( $items, array( 'title' => $title ), array( 'id' => $item_id ), array( '%s' ), array( '%d' ) );
				}
				if ( array_key_exists( $pid, $touched_posts ) ) {
					$done = 'pub' === ( $post['s'] ?? '' );
					if ( $done !== (bool) (int) $row['is_done'] ) {
						$wpdb->update( $items, array( 'is_done' => $done ? 1 : 0 ), array( 'id' => $item_id ), array( '%d' ), array( '%d' ) );
						if ( $done ) {
							Blocks::close_target( 'item', $item_id );
						}
					}
				}
				continue;
			}
			if ( 't' === $parsed['kind'] ) {
				$day_iso = $parsed['day'];
				if ( ! array_key_exists( $day_iso, $touched_days ) ) {
					continue;
				}
				$day_data = $touched_days[ $day_iso ];
				$found    = null;
				if ( is_array( $day_data ) ) {
					foreach ( (array) ( $day_data['t'] ?? array() ) as $task ) {
						if ( is_array( $task ) && (string) ( $task['id'] ?? '' ) === $parsed['task_id'] ) {
							$found = $task;
							break;
						}
					}
				}
				if ( null === $found ) {
					$drop[] = $item_id;
					continue;
				}
				$title = mb_substr( Text::line( (string) ( $found['n'] ?? '' ) ), 0, self::TITLE_MAX );
				if ( '' !== $title && $title !== $row['title'] ) {
					$wpdb->update( $items, array( 'title' => $title ), array( 'id' => $item_id ), array( '%s' ), array( '%d' ) );
				}
				$done = ! empty( $found['d'] );
				if ( $done !== (bool) (int) $row['is_done'] ) {
					$wpdb->update( $items, array( 'is_done' => $done ? 1 : 0 ), array( 'id' => $item_id ), array( '%d' ), array( '%d' ) );
					if ( $done ) {
						Blocks::close_target( 'item', $item_id );
					}
				}
				continue;
			}
			// Автозадача дня.
			$pid     = $parsed['post_id'];
			$day_iso = $parsed['day'];
			if ( ! array_key_exists( $pid, $touched_posts ) && ! array_key_exists( $day_iso, $touched_days ) && ! $touched_pls ) {
				continue;
			}
			$post = $get_post( $pid );
			if ( null === $post ) {
				$drop[] = $item_id;
				continue;
			}
			if ( array_key_exists( $pid, $touched_posts ) || isset( $touched_pls[ (string) ( $post['p'] ?? '' ) ] ) ) {
				$title = self::promo_auto_title( $parsed['auto_kind'], $post, $get_pl( (string) ( $post['p'] ?? '' ) ) );
				if ( '' !== $title && $title !== $row['title'] ) {
					$wpdb->update( $items, array( 'title' => $title ), array( 'id' => $item_id ), array( '%s' ), array( '%d' ) );
				}
			}
			if ( array_key_exists( $day_iso, $touched_days ) || ( 'post' === $parsed['auto_kind'] && array_key_exists( $pid, $touched_posts ) ) ) {
				$day_data = array_key_exists( $day_iso, $touched_days ) ? $touched_days[ $day_iso ] : self::field_json( $page_id, 'day.' . $day_iso );
				$done     = ( is_array( $day_data ) && in_array( $parsed['auto_key'], (array) ( $day_data['a'] ?? array() ), true ) )
					|| ( 'post' === $parsed['auto_kind'] && 'pub' === ( $post['s'] ?? '' ) );
				if ( $done !== (bool) (int) $row['is_done'] ) {
					$wpdb->update( $items, array( 'is_done' => $done ? 1 : 0 ), array( 'id' => $item_id ), array( '%d' ), array( '%d' ) );
					if ( $done ) {
						Blocks::close_target( 'item', $item_id );
					}
				}
			}
		}

		if ( $drop ) {
			Plan::remove( $drop );
		}
	}

	/**
	 * Дело правится в календаре или плане: название и отметка передаются источнику.
	 *
	 * @param int         $user_id Пользователь.
	 * @param int         $id      Дело.
	 * @param string|null $title   Новое название или null.
	 * @param bool|null   $done    Новая отметка или null.
	 * @return \WP_Error|null
	 */
	public static function push_item( int $user_id, int $id, ?string $title, ?bool $done ): ?\WP_Error {
		$ref = self::ref_of_item( $user_id, $id );
		if ( '' === $ref ) {
			return null;
		}
		$promo = self::parse_promo( $ref );
		if ( null !== $promo ) {
			return self::push_promo_item( $user_id, $id, $promo, $title, $done );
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
	 * Передаёт правки дела из календаря обратно в «Маркетинг».
	 *
	 * @param int                 $user_id Пользователь.
	 * @param int                 $id      Дело.
	 * @param array<string,mixed> $promo   Результат parse_promo().
	 * @param string|null         $title   Новое название или null.
	 * @param bool|null           $done    Новая отметка или null.
	 * @return \WP_Error|null
	 */
	private static function push_promo_item( int $user_id, int $id, array $promo, ?string $title, ?bool $done ): ?\WP_Error {
		$project = Nodes::row( $promo['project_id'] );
		if ( ! $project || 0 !== $project['depth'] ) {
			self::detach( $id );
			return null;
		}
		$inst = Tools::instance( $promo['project_id'], $promo['page'] );
		if ( Nodes::is_hidden( $project ) || ! $inst ) {
			return null;
		}
		if ( 'p' === $promo['kind'] ) {
			// Статус публикации из календаря не меняется; синхронизируется только название.
			if ( null === $title ) {
				return null;
			}
			$post = self::field_json( $inst['id'], 'post.' . $promo['post_id'] );
			if ( null === $post ) {
				self::detach( $id );
				return null;
			}
			$pl_name   = self::promo_platform_name( $inst['id'], (string) ( $post['p'] ?? '' ) );
			$new_topic = $title;
			if ( '' !== $pl_name && str_starts_with( $new_topic, $pl_name . ': ' ) ) {
				$new_topic = trim( substr( $new_topic, strlen( $pl_name . ': ' ) ) );
			}
			$new_topic = mb_substr( Text::line( $new_topic ), 0, 200 );
			if ( '' === $new_topic || $new_topic === (string) ( $post['t'] ?? '' ) ) {
				return null;
			}
			$post['t'] = $new_topic;
			$written   = Tools::write( $inst, array( 'post.' . $promo['post_id'] => wp_json_encode( $post, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES ) ), $user_id );
			return is_wp_error( $written ) ? $written : null;
		}
		if ( 't' === $promo['kind'] ) {
			$day = self::field_json( $inst['id'], 'day.' . $promo['day'] );
			if ( null === $day || ! is_array( $day['t'] ?? null ) ) {
				self::detach( $id );
				return null;
			}
			$found   = false;
			$changed = false;
			foreach ( $day['t'] as &$task ) {
				if ( ! is_array( $task ) || (string) ( $task['id'] ?? '' ) !== $promo['task_id'] ) {
					continue;
				}
				$found = true;
				if ( null !== $title && $title !== (string) ( $task['n'] ?? '' ) ) {
					$task['n'] = mb_substr( Text::line( $title ), 0, 200 );
					$changed   = true;
				}
				if ( null !== $done ) {
					$g = isset( $task['g'] ) ? (int) $task['g'] : 1;
					if ( $g > 1 ) {
						$next_c = $done ? $g : 0;
						$next_d = $done ? 1 : 0;
						if ( (int) ( $task['c'] ?? 0 ) !== $next_c || (int) ( $task['d'] ?? 0 ) !== $next_d ) {
							$task['c'] = $next_c;
							$task['d'] = $next_d;
							$changed   = true;
						}
					} elseif ( (bool) (int) ( $task['d'] ?? 0 ) !== $done ) {
						$task['d'] = $done ? 1 : 0;
						$changed   = true;
					}
				}
				break;
			}
			unset( $task );
			if ( ! $found ) {
				self::detach( $id );
				return null;
			}
			if ( ! $changed ) {
				return null;
			}
			$written = Tools::write( $inst, array( 'day.' . $promo['day'] => wp_json_encode( $day, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES ) ), $user_id );
			return is_wp_error( $written ) ? $written : null;
		}
		// Автозадача дня: передаём только отметку выполнения (в day.<дата>.a[]).
		if ( null === $done ) {
			return null;
		}
		$day = self::field_json( $inst['id'], 'day.' . $promo['day'] ) ?? array();
		$a   = array_values( array_filter( (array) ( $day['a'] ?? array() ), 'is_string' ) );
		$has = in_array( $promo['auto_key'], $a, true );
		if ( $done && ! $has ) {
			$a[] = $promo['auto_key'];
		} elseif ( ! $done && $has ) {
			$a = array_values( array_diff( $a, array( $promo['auto_key'] ) ) );
		} else {
			return null;
		}
		$next = array();
		if ( $a ) {
			$next['a'] = $a;
		}
		if ( ! empty( $day['t'] ) && is_array( $day['t'] ) ) {
			$next['t'] = $day['t'];
		}
		$val     = $next ? wp_json_encode( $next, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES ) : null;
		$written = Tools::write( $inst, array( 'day.' . $promo['day'] => $val ), $user_id );
		return is_wp_error( $written ) ? $written : null;
	}

	/**
	 * Снимает связь дела с источником.
	 *
	 * @param int $id Дело.
	 */
	private static function detach( int $id ): void {
		global $wpdb;
		$wpdb->update( Schema::table( 'plan_items' ), array( 'step_ref' => null ), array( 'id' => $id ), null, array( '%d' ) );
	}

	/**
	 * Проект удаляется: связанные с его страницами дела уходят с блоками. Внутри транзакции удаления проекта.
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
	 * Страница-инструмент очищается или удаляется: связанные с ней дела уходят с блоками. Внутри транзакции.
	 *
	 * @param int    $project_id Проект.
	 * @param string $page       Ключ страницы.
	 * @throws Db_Failure Если запрос не выполнился.
	 */
	public static function delete_for_page( int $project_id, string $page ): void {
		global $wpdb;
		$items = Schema::table( 'plan_items' );
		$rows  = $wpdb->get_results( $wpdb->prepare( "SELECT id, step_ref FROM $items WHERE step_ref LIKE %s", $wpdb->esc_like( $project_id . '.' ) . '%' ), ARRAY_A );
		$ids   = array();
		foreach ( $rows as $row ) {
			$ref    = (string) $row['step_ref'];
			$parsed = self::parse( $ref );
			if ( $parsed && $parsed[0] === $project_id && $parsed[3] === $page ) {
				$ids[] = (int) $row['id'];
				continue;
			}
			$promo = self::parse_promo( $ref );
			if ( $promo && $promo['project_id'] === $project_id && $promo['page'] === $page ) {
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
	 * Для календаря: адрес страницы, проект и название раздела/этапа по ссылкам.
	 *
	 * @param list<string> $refs Ссылки.
	 * @return array<string,array<string,mixed>> Ссылка => url, project, stage или hidden.
	 */
	public static function context( array $refs ): array {
		global $wpdb;
		$by        = array();
		$page_keys = array();
		foreach ( array_unique( $refs ) as $ref ) {
			$r     = (string) $ref;
			$promo = self::parse_promo( $r );
			if ( null !== $promo ) {
				$by[ $promo['project_id'] ][ $r ] = array( 'type' => 'promo', 'data' => $promo );
				$page_keys[ $promo['page'] ]      = true;
				continue;
			}
			$parts = self::parse( $r );
			if ( $parts ) {
				$by[ $parts[0] ][ $r ]   = array( 'type' => 'gp', 'data' => $parts );
				$page_keys[ $parts[3] ] = true;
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
		$keys = array_keys( $page_keys );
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
			foreach ( $list as $ref => $entry ) {
				$pk                         = 'promo' === $entry['type'] ? $entry['data']['page'] : $entry['data'][3];
				$by_page[ $pk ][ $ref ]     = $entry;
			}
			$base = Projects::url( $project_id );
			foreach ( $by_page as $page_key => $sub ) {
				if ( ! isset( $page[ $project_id ][ $page_key ] ) ) {
					continue;
				}
				$page_id = $page[ $project_id ][ $page_key ];
				if ( self::is_promo_page( $page_key ) ) {
					$need = array( 'cfg.tab' => true, 'cfg.title' => true );
					foreach ( $sub as $entry ) {
						$d = $entry['data'];
						if ( 'p' === $d['kind'] || 'a' === $d['kind'] ) {
							$need[ 'post.' . $d['post_id'] ] = true;
						}
						if ( 't' === $d['kind'] ) {
							$need[ 'day.' . $d['day'] ] = true;
						}
					}
					$marks  = implode( ',', array_fill( 0, count( $need ), '%s' ) );
					$stored = array();
					foreach ( (array) $wpdb->get_results( $wpdb->prepare( "SELECT field_key, value FROM $vals WHERE page_id = %d AND field_key IN ($marks)", array_merge( array( $page_id ), array_keys( $need ) ) ), ARRAY_A ) as $row ) { // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- только плейсхолдеры.
						$stored[ (string) $row['field_key'] ] = (string) $row['value'];
					}
					$tab_name = Text::line( (string) ( $stored['cfg.tab'] ?? $stored['cfg.title'] ?? '' ) );
					if ( '' === $tab_name ) {
						$tab_name = 'Маркетинг';
					}
					foreach ( $sub as $ref => $entry ) {
						$d = $entry['data'];
						if ( ( 'p' === $d['kind'] || 'a' === $d['kind'] ) && ! isset( $stored[ 'post.' . $d['post_id'] ] ) ) {
							continue;
						}
						if ( 't' === $d['kind'] ) {
							$day = json_decode( $stored[ 'day.' . $d['day'] ] ?? '', true, 10 );
							$ok  = false;
							foreach ( (array) ( $day['t'] ?? array() ) as $task ) {
								if ( is_array( $task ) && (string) ( $task['id'] ?? '' ) === $d['task_id'] ) {
									$ok = true;
									break;
								}
							}
							if ( ! $ok ) {
								continue;
							}
						}
						$out[ $ref ] = array(
							'url'     => $base . 'tool/' . $page_key . '/',
							'project' => array(
								'id'    => $project_id,
								'title' => $title[ $project_id ],
								'url'   => $base,
							),
							'stage'   => $tab_name . ' · ' . ( 'p' === $d['kind'] ? 'Публикации' : 'Задачи дня' ),
						);
					}
					continue;
				}
				$need = array();
				foreach ( $sub as $entry ) {
					$parts                                        = $entry['data'];
					$need[ 'stage.' . $parts[1] ]                 = true;
					$need[ 'step.' . $parts[1] . '.' . $parts[2] ] = true;
				}
				$marks  = implode( ',', array_fill( 0, count( $need ), '%s' ) );
				$stored = array();
				foreach ( (array) $wpdb->get_results( $wpdb->prepare( "SELECT field_key, value FROM $vals WHERE page_id = %d AND field_key IN ($marks)", array_merge( array( $page_id ), array_keys( $need ) ) ), ARRAY_A ) as $row ) { // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- только плейсхолдеры.
					$stored[ (string) $row['field_key'] ] = (string) $row['value'];
				}
				foreach ( $sub as $ref => $entry ) {
					$parts = $entry['data'];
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
	 * Элементы страницы, поставленные в календарь пользователем: ключ => дело, число блоков и ближайший день.
	 *
	 * @param int    $user_id    Пользователь.
	 * @param int    $project_id Проект.
	 * @param string $page       Ключ страницы.
	 * @return array<string,array{item_id:int,blocks:int,next:?string}>
	 */
	public static function planned( int $user_id, int $project_id, string $page = self::PAGE ): array {
		global $wpdb;
		$items    = Schema::table( 'plan_items' );
		$blocks   = Schema::table( 'blocks' );
		$is_promo = self::is_promo_page( $page );
		$prefix   = $is_promo ? $project_id . '.pm:' : $project_id . '.';
		$rows     = $wpdb->get_results(
			$wpdb->prepare(
				"SELECT i.id, i.step_ref, COUNT(b.id) AS n, MIN(CASE WHEN COALESCE(b.day_end, b.day) >= %s OR b.repeat_kind IS NOT NULL THEN b.day END) AS next
				FROM $items i LEFT JOIN $blocks b ON b.item_id = i.id AND b.user_id = i.user_id
				WHERE i.user_id = %d AND i.node_id IS NULL AND i.is_done = 0 AND i.step_ref LIKE %s GROUP BY i.id, i.step_ref",
				Calendar::today(),
				$user_id,
				$wpdb->esc_like( $prefix ) . '%'
			),
			ARRAY_A
		);
		$out = array();
		foreach ( $rows ? $rows : array() as $row ) {
			if ( (int) $row['n'] <= 0 ) {
				continue;
			}
			$ref = (string) $row['step_ref'];
			if ( $is_promo ) {
				$promo = self::parse_promo( $ref );
				if ( $promo && $promo['page'] === $page ) {
					$out[ $promo['plan_key'] ] = array(
						'item_id' => (int) $row['id'],
						'blocks'  => (int) $row['n'],
						'next'    => empty( $row['next'] ) ? null : (string) $row['next'],
					);
				}
				continue;
			}
			$parts = self::parse( $ref );
			if ( $parts && $parts[3] === $page ) {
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
