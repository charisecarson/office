<?php
/**
 * Страницы-инструменты проекта: реестр страниц, включение в проекте, значения полей, выгрузка и импорт Markdown.
 *
 * @package Office\Core
 */

namespace Office\Core;

defined( 'ABSPATH' ) || exit;

// phpcs:disable WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared, WordPress.DB.PreparedSQL.NotPrepared -- свои таблицы, имена из Schema::table().

/**
 * Реестр страниц — в коде (REGISTRY), не в базе: страница появляется в офисе с новой версией плагина и темы.
 * В базе: какие страницы включены в каком проекте (tool_pages) и значения полей (tool_values: страница, проект, ключ,
 * значение, кто и когда изменил). Всё только для office_manage; клиенту страницы не видны.
 */
final class Tools {

	/**
	 * Страницы релиза: ключ => класс-наследник Tool_Page.
	 */
	private const REGISTRY = array(
		'goal-path'     => Tool_Pages\Goal_Path::class,
		'goal-path-2'   => Tool_Pages\Goal_Path_Two::class,
		'wall'          => Tool_Pages\Wall_Page::class,
		'wall-2'        => Tool_Pages\Wall_Page_Two::class,
		'workouts'      => Tool_Pages\Workouts::class,
		'promo'         => Tool_Pages\Promo::class,
		'concepts'      => Tool_Pages\Concepts::class,
		'google'        => Tool_Pages\Google_Page::class,
		'html'          => Tool_Pages\Html_Page::class,
	);

	/**
	 * Страницы разработки: только при OFFICE_DEV_TOOLS в wp-config.php (стенд). В релизе их нет.
	 */
	private const DEV = array(
		'dev-sample' => Tool_Pages\Dev_Sample::class,
	);

	/**
	 * Значки, из которых выбирается значок страницы (поле cfg.icon): имя в спрайте темы без i- => подпись. Один список для всех
	 * страниц-инструментов: страница проверяет значение через Tool_Page::clean_icon, а экран берёт тот же список из office_app_config.
	 */
	public const ICONS = array(
		'checks'       => 'Список с галочками',
		'check-circle' => 'Готово',
		'check'        => 'Галочка',
		'star'         => 'Звезда',
		'pin'          => 'Булавка',
		'plan'         => 'План',
		'kanban'       => 'Доска',
		'list'         => 'Список',
		'list-ol'      => 'Нумерованный список',
		'list-tree'    => 'Дерево',
		'chart'        => 'График',
		'calendar'     => 'Календарь',
		'clock'        => 'Часы',
		'timer'        => 'Таймер',
		'hourglass'    => 'Песочные часы',
		'play'         => 'Старт',
		'send'         => 'Отправка',
		'repeat'       => 'Повтор',
		'file-text'    => 'Документ',
		'doc'          => 'Google Документ',
		'code'         => 'Код страницы',
		'table'        => 'Таблица',
		'info'         => 'Информация',
		'reference'    => 'Справочник',
		'projects'     => 'Проекты',
		'home'         => 'Дом',
		'user'         => 'Человек',
		'message'      => 'Сообщение',
		'sun'          => 'Солнце',
		'grid'         => 'Четыре квадрата',
		'note'         => 'Заметка',
		'clip'         => 'Скрепка',
		'subs'         => 'Подзадачи',
		'prompt'       => 'Промт',
		'database'     => 'База',
		'link'         => 'Ссылка',
		'tag'          => 'Метка',
		'file'         => 'Файл',
		'image'        => 'Картинка',
		'settings'     => 'Настройки',
		'archive'      => 'Архив',
	);

	/**
	 * Жёсткий предел значения в знаках для любой страницы.
	 */
	public const VALUE_MAX = 10000;

	/**
	 * Полей за один запрос записи.
	 */
	public const BATCH_MAX = 500;

	/**
	 * Полей у одной страницы проекта.
	 */
	public const PAGE_MAX = 20000;

	/**
	 * Предел суммарной длины значений одной страницы проекта в знаках (экран и GET values отдают страницу целиком).
	 */
	public const PAGE_CHARS = 3000000;

	/**
	 * Предел текста импорта в знаках. Один предел для окна импорта (получает его от сервера) и для сервера.
	 */
	public const IMPORT_MAX = 1000000;

	/**
	 * Строк в одном многострочном INSERT и его предел в байтах (max_allowed_packet хостинга может быть мал).
	 */
	private const INSERT_ROWS  = 200;
	private const INSERT_BYTES = 500000;

	/**
	 * Сколько строк каждого вида показывает предпросмотр импорта.
	 */
	private const PREVIEW_ROWS = 50;

	/**
	 * Включены ли страницы разработки: только строго `true` (строка 'false', 1 и 'yes' не включают).
	 */
	public static function dev(): bool {
		return defined( 'OFFICE_DEV_TOOLS' ) && true === OFFICE_DEV_TOOLS;
	}

	/**
	 * Безопасная ссылка для значения поля: https://, http:// (с хостом, без логина и пароля) или mailto:. Пробелы, управляющие
	 * и невидимые знаки, кавычки, скобки тега и обратная косая запрещены. Любая другая схема (javascript:, data:, tg:, vbscript:)
	 * и ссылка без схемы — null. Ссылки t.me проходят как https. Возвращает строку как есть, без пересборки.
	 *
	 * @param string $url Ссылка.
	 */
	public static function safe_url( string $url ): ?string {
		if ( '' === $url || strlen( $url ) > 2000 ) {
			return null;
		}
		$bad = '\s\p{C}<>"\'`\\\\';
		return 1 === preg_match( '~^(?:https?://[^' . $bad . '/?#@]+(?:[/?#][^' . $bad . ']*)?|mailto:[^' . $bad . ']+)\z~iu', $url ) ? $url : null;
	}

	/**
	 * Все доступные страницы: ключ => объект.
	 *
	 * @return array<string,Tool_Page>
	 */
	public static function registry(): array {
		static $pages = null;
		if ( null === $pages ) {
			$pages = array();
			foreach ( self::REGISTRY + ( self::dev() ? self::DEV : array() ) as $key => $class ) {
				$page = new $class();
				if ( $page instanceof Tool_Page && $page->key() === $key && preg_match( '/^[a-z][a-z0-9-]{1,39}$/D', $key ) ) {
					$pages[ $key ] = $page;
				}
			}
		}
		return $pages;
	}

	/**
	 * Страница по ключу.
	 *
	 * @param string $key Ключ.
	 */
	/**
	 * Тип страницы-инструмента по её ключу (wall, goal-path, dev-sample) или null.
	 *
	 * @param string $key Ключ страницы.
	 */
	public static function type_of( string $key ): ?string {
		if ( 1 === preg_match( '/^wall(?:-[a-z0-9]{1,30})?\z/D', $key ) ) {
			return 'wall';
		}
		if ( 1 === preg_match( '/^goal-path(?:-[a-z0-9]{1,30})?\z/D', $key ) ) {
			return 'goal-path';
		}
		if ( 1 === preg_match( '/^workouts(?:-[a-z0-9]{1,30})?\z/D', $key ) ) {
			return 'workouts';
		}
		if ( 1 === preg_match( '/^promo(?:-[a-z0-9]{1,30})?\z/D', $key ) ) {
			return 'promo';
		}
		if ( 1 === preg_match( '/^concepts(?:-[a-z0-9]{1,30})?\z/D', $key ) ) {
			return 'concepts';
		}
		if ( 1 === preg_match( '/^google(?:-[a-z0-9]{1,30})?\z/D', $key ) ) {
			return 'google';
		}
		if ( 1 === preg_match( '/^html(?:-[a-z0-9]{1,30})?\z/D', $key ) ) {
			return 'html';
		}
		if ( 'dev-sample' === $key && self::dev() ) {
			return 'dev-sample';
		}
		return null;
	}

	public static function page( string $key ): ?Tool_Page {
		$reg = self::registry();
		if ( isset( $reg[ $key ] ) ) {
			return $reg[ $key ];
		}
		static $dynamic = array();
		if ( array_key_exists( $key, $dynamic ) ) {
			return $dynamic[ $key ];
		}
		$type = self::type_of( $key );
		if ( 'wall' === $type ) {
			$dynamic[ $key ] = new Tool_Pages\Wall_Page( $key );
		} elseif ( 'goal-path' === $type ) {
			$dynamic[ $key ] = new Tool_Pages\Goal_Path( $key );
		} elseif ( 'workouts' === $type ) {
			$dynamic[ $key ] = new Tool_Pages\Workouts( $key );
		} elseif ( 'promo' === $type ) {
			$dynamic[ $key ] = new Tool_Pages\Promo( $key );
		} elseif ( 'concepts' === $type ) {
			$dynamic[ $key ] = new Tool_Pages\Concepts( $key );
		} elseif ( 'google' === $type ) {
			$dynamic[ $key ] = new Tool_Pages\Google_Page( $key );
		} elseif ( 'html' === $type ) {
			$dynamic[ $key ] = new Tool_Pages\Html_Page( $key );
		} else {
			$dynamic[ $key ] = null;
		}
		return $dynamic[ $key ];
	}

	/**
	 * Основные вкладки проекта, которые можно спрятать (шаг 46): ключ в tool_pages => ключ вкладки. Строка с enabled = 0 — вкладка скрыта,
	 * нет строки — показана. Данные вкладки не трогаются.
	 */
	public const MAIN_TABS = array(
		'tab-tasks' => 'tasks',
		'tab-board' => 'board',
		'tab-wall'  => 'wall',
	);

	public const TAB_META_KEY        = 'project-tabs';
	public const RENAMABLE_MAIN_TABS = array( 'tasks', 'board', 'wall', 'files' );

	/**
	 * Порядок вкладок и переименованные основные вкладки проекта (без миграций БД: хранятся в tool_pages/tool_values под ключом project-tabs).
	 *
	 * @param int $project_id Проект.
	 * @return array{order:list<string>,names:array<string,string>}
	 */
	public static function tab_prefs( int $project_id ): array {
		global $wpdb;
		$pages  = Schema::table( 'tool_pages' );
		$values = Schema::table( 'tool_values' );
		$pid    = (int) $wpdb->get_var(
			$wpdb->prepare( "SELECT id FROM $pages WHERE project_id = %d AND page_key = %s", $project_id, self::TAB_META_KEY )
		);
		$out    = array(
			'order' => array(),
			'names' => array(),
		);
		if ( ! $pid ) {
			return $out;
		}
		$rows = $wpdb->get_results(
			$wpdb->prepare( "SELECT field_key, value FROM $values WHERE page_id = %d AND field_key IN ('order','names')", $pid ),
			ARRAY_A
		);
		foreach ( $rows ? $rows : array() as $row ) {
			$decoded = json_decode( (string) $row['value'], true );
			if ( 'order' === $row['field_key'] && is_array( $decoded ) ) {
				foreach ( $decoded as $k ) {
					if ( is_string( $k ) && self::valid_tab_order_key( $k ) ) {
						$out['order'][] = $k;
					}
				}
			} elseif ( 'names' === $row['field_key'] && is_array( $decoded ) ) {
				foreach ( $decoded as $k => $v ) {
					if ( in_array( $k, self::RENAMABLE_MAIN_TABS, true ) && is_string( $v ) && '' !== trim( $v ) ) {
						$out['names'][ $k ] = trim( $v );
					}
				}
			}
		}
		return $out;
	}

	private static function valid_tab_order_key( string $key ): bool {
		if ( in_array( $key, self::RENAMABLE_MAIN_TABS, true ) ) {
			return true;
		}
		return 1 === preg_match( '/^tool:[a-z][a-z0-9-]{1,39}\z/D', $key );
	}

	/**
	 * Сохраняет порядок вкладок и/или переименования основных вкладок проекта.
	 *
	 * @param int                       $project_id Проект.
	 * @param list<string>|null         $order      Новый порядок ключей (null — не менять).
	 * @param array<string,string>|null $names      Частичное обновление имён основных вкладок (пустая строка сбрасывает имя).
	 * @return array{order:list<string>,names:array<string,string>}|\WP_Error
	 */
	public static function save_tab_prefs( int $project_id, ?array $order = null, ?array $names = null ) {
		$cur = self::tab_prefs( $project_id );
		if ( null !== $order ) {
			if ( count( $order ) > 60 ) {
				return Db::bad( 'office_tool_value', 'Слишком много вкладок в порядке.' );
			}
			$clean_order = array();
			$seen        = array();
			foreach ( $order as $k ) {
				if ( ! is_string( $k ) || ! self::valid_tab_order_key( $k ) ) {
					return Db::bad( 'office_tool_value', 'Неверный ключ вкладки в порядке.' );
				}
				if ( ! isset( $seen[ $k ] ) ) {
					$seen[ $k ]    = true;
					$clean_order[] = $k;
				}
			}
			$cur['order'] = $clean_order;
		}
		if ( null !== $names ) {
			foreach ( $names as $k => $v ) {
				if ( ! in_array( $k, self::RENAMABLE_MAIN_TABS, true ) || ! is_string( $v ) ) {
					return Db::bad( 'office_tool_value', 'Переименовать можно только основные вкладки проекта.' );
				}
				$t = trim( (string) preg_replace( '/\s+/u', ' ', self::plain( $v ) ) );
				if ( '' === $t ) {
					unset( $cur['names'][ $k ] );
				} elseif ( Text::length( $t ) > 30 ) {
					return Db::bad( 'office_tool_value', 'Название вкладки: не длиннее 30 знаков.' );
				} else {
					$cur['names'][ $k ] = $t;
				}
			}
		}

		global $wpdb;
		$pages  = Schema::table( 'tool_pages' );
		$values = Schema::table( 'tool_values' );
		$now    = Schema::now();
		$pid    = (int) $wpdb->get_var(
			$wpdb->prepare( "SELECT id FROM $pages WHERE project_id = %d AND page_key = %s", $project_id, self::TAB_META_KEY )
		);
		if ( ! $pid ) {
			$wpdb->insert(
				$pages,
				array(
					'project_id' => $project_id,
					'page_key'   => self::TAB_META_KEY,
					'enabled'    => 0,
					'created_at' => $now,
					'updated_at' => $now,
				),
				array( '%d', '%s', '%d', '%s', '%s' )
			);
			$pid = (int) $wpdb->insert_id;
		}
		if ( ! $pid ) {
			return Rest\Base::db_error();
		}
		$uid = get_current_user_id();
		foreach ( array( 'order' => $cur['order'], 'names' => $cur['names'] ) as $fk => $val ) {
			$json = wp_json_encode( $val, JSON_UNESCAPED_UNICODE );
			$ok = $wpdb->query(
				$wpdb->prepare(
					"INSERT INTO $values (page_id, project_id, field_key, value, updated_by, updated_at) VALUES (%d, %d, %s, %s, %d, %s)
					ON DUPLICATE KEY UPDATE value = VALUES(value), updated_by = VALUES(updated_by), updated_at = VALUES(updated_at)",
					$pid,
					$project_id,
					$fk,
					$json,
					$uid,
					$now
				)
			);
			if ( false === $ok ) {
				return Rest\Base::db_error();
			}
		}
		return $cur;
	}

	/**
	 * Скрытые основные вкладки проекта.
	 *
	 * @param int $project_id Проект.
	 * @return list<string> Ключи вкладок: tasks, board, wall.
	 */
	public static function hidden_tabs( int $project_id ): array {
		global $wpdb;
		$table = Schema::table( 'tool_pages' );
		$marks = implode( ',', array_fill( 0, count( self::MAIN_TABS ), '%s' ) );
		$args  = array_merge( array( $project_id ), array_keys( self::MAIN_TABS ) );
		$keys  = $wpdb->get_col( $wpdb->prepare( "SELECT page_key FROM $table WHERE project_id = %d AND enabled = 0 AND page_key IN ($marks)", $args ) );
		$out   = array();
		foreach ( $keys ? $keys : array() as $key ) {
			$out[] = self::MAIN_TABS[ $key ];
		}
		return $out;
	}

	/**
	 * Сколько вкладок осталось бы у проекта: показанные основные плюс включённые страницы.
	 *
	 * @param list<string> $hidden Какие основные вкладки скрыты.
	 * @param int          $tools  Сколько включённых страниц.
	 */
	private static function tabs_left( array $hidden, int $tools ): int {
		return count( self::MAIN_TABS ) - count( $hidden ) + $tools;
	}

	/**
	 * Показывает или прячет основную вкладку. Последнюю оставшуюся вкладку спрятать нельзя.
	 *
	 * @param int    $project_id Проект.
	 * @param string $key        Ключ tab-tasks, tab-board или tab-wall.
	 * @param bool   $on         Показывать.
	 * @return array{key:string,enabled:bool}|\WP_Error
	 */
	public static function set_tab( int $project_id, string $key, bool $on ) {
		if ( ! isset( self::MAIN_TABS[ $key ] ) ) {
			return Rest\Base::not_found( 'Такой вкладки нет. Обнови страницу.' );
		}
		$hidden = array_diff( self::hidden_tabs( $project_id ), array( self::MAIN_TABS[ $key ] ) );
		if ( ! $on ) {
			$hidden[] = self::MAIN_TABS[ $key ];
			if ( self::tabs_left( $hidden, count( self::enabled( $project_id ) ) ) < 1 ) {
				return Db::bad( 'office_last_tab', 'Нужна хотя бы одна вкладка. Эту отключить нельзя.' );
			}
		}
		global $wpdb;
		$table = Schema::table( 'tool_pages' );
		if ( $on ) {
			$done = $wpdb->delete( $table, array( 'project_id' => $project_id, 'page_key' => $key ), array( '%d', '%s' ) );
		} else {
			$now  = Schema::now();
			$done = $wpdb->query(
				$wpdb->prepare(
					"INSERT INTO $table (project_id, page_key, enabled, created_at, updated_at) VALUES (%d, %s, 0, %s, %s) ON DUPLICATE KEY UPDATE enabled = 0, updated_at = VALUES(updated_at)",
					$project_id,
					$key,
					$now,
					$now
				)
			);
		}
		return false === $done ? Rest\Base::db_error() : array( 'key' => $key, 'enabled' => $on );
	}

	/**
	 * Все страницы реестра с признаком «включена в проекте», в порядке реестра.
	 *
	 * @param int $project_id Проект.
	 * @return list<array{key:string,title:string,note:string,icon:string,enabled:bool}>
	 */
	public static function for_project( int $project_id ): array {
		global $wpdb;
		$table  = Schema::table( 'tool_pages' );
		$keys   = (array) $wpdb->get_col( $wpdb->prepare( "SELECT page_key FROM $table WHERE project_id = %d AND enabled = 1 ORDER BY id ASC", $project_id ) );
		$titles = self::tab_titles( $project_id );
		$icons  = self::tab_icons( $project_id );
		$out    = array();
		foreach ( $keys as $key ) {
			$key = (string) $key;
			if ( isset( self::MAIN_TABS[ $key ] ) ) {
				continue;
			}
			$page = self::page( $key );
			if ( ! $page ) {
				continue;
			}
			$row          = self::shape( $page, true, $icons[ $key ] ?? null );
			$row['type']  = self::type_of( $key ) ?? $key;
			if ( isset( $titles[ $key ] ) ) {
				$row['title'] = $titles[ $key ];
			}
			$out[] = $row;
		}
		return $out;
	}

	/**
	 * Значения одного служебного поля (cfg.*) у страниц проекта: ключ страницы => непустое значение.
	 *
	 * @param int    $project_id Проект.
	 * @param string $field      Поле: cfg.tab или cfg.icon.
	 * @return array<string,string>
	 */
	private static function cfg_values( int $project_id, string $field ): array {
		global $wpdb;
		$pages = Schema::table( 'tool_pages' );
		$vals  = Schema::table( 'tool_values' );
		$rows  = $wpdb->get_results( $wpdb->prepare( "SELECT p.page_key AS page_key, v.value AS value FROM $vals v JOIN $pages p ON p.id = v.page_id WHERE p.project_id = %d AND v.field_key = %s", $project_id, $field ), ARRAY_A );
		$out   = array();
		foreach ( $rows ? $rows : array() as $row ) {
			$value = trim( (string) $row['value'] );
			if ( '' !== $value && null !== self::page( (string) $row['page_key'] ) ) {
				$out[ $row['page_key'] ] = $value;
			}
		}
		return $out;
	}

	/**
	 * Свои названия вкладок (значение cfg.tab страницы): ключ страницы => название. Нет значения — вкладка с названием по умолчанию.
	 *
	 * @param int $project_id Проект.
	 * @return array<string,string>
	 */
	public static function tab_titles( int $project_id ): array {
		return self::cfg_values( $project_id, 'cfg.tab' );
	}

	/**
	 * Свои значки страниц (значение cfg.icon): ключ страницы => имя значка из ICONS. Значение не из списка не применяется.
	 *
	 * @param int $project_id Проект.
	 * @return array<string,string>
	 */
	public static function tab_icons( int $project_id ): array {
		return array_filter( self::cfg_values( $project_id, 'cfg.icon' ), static fn( $name ) => isset( self::ICONS[ $name ] ) );
	}

	/**
	 * Включённые в проекте страницы (для вкладок).
	 *
	 * @param int $project_id Проект.
	 * @return list<array{key:string,title:string,note:string,icon:string,enabled:bool}>
	 */
	public static function enabled( int $project_id ): array {
		return array_values( array_filter( self::for_project( $project_id ), static fn( $p ) => $p['enabled'] ) );
	}

	/**
	 * Включает или выключает страницу в проекте. Значения при выключении не удаляются.
	 *
	 * @param int    $project_id Проект.
	 * @param string $key        Страница.
	 * @param bool   $on         Включить.
	 * @return array{key:string,title:string,note:string,icon:string,enabled:bool}|\WP_Error
	 */
	public static function set_enabled( int $project_id, string $key, bool $on ) {
		if ( isset( self::MAIN_TABS[ $key ] ) ) {
			return self::set_tab( $project_id, $key, $on );
		}
		$page = self::page( $key );
		if ( ! $page ) {
			return Rest\Base::not_found( 'Такой страницы нет. Обнови страницу.' );
		}
		if ( $on ) {
			$refused = $page->may_enable( $project_id );
			if ( $refused ) {
				return $refused;
			}
		}
		if ( ! $on ) {
			$others = count( array_filter( self::enabled( $project_id ), static fn( $p ) => $p['key'] !== $key ) );
			if ( self::tabs_left( self::hidden_tabs( $project_id ), $others ) < 1 ) {
				return Db::bad( 'office_last_tab', 'Нужна хотя бы одна вкладка. Эту отключить нельзя.' );
			}
		}
		global $wpdb;
		$table = Schema::table( 'tool_pages' );
		$now   = Schema::now();
		if ( $on && $page->storage_key() !== $key ) {
			// Данные страницы лежат в строке другой страницы проекта: сначала создать её (выключенной), если ещё нет, чтобы страница не включилась без строки данных. Включённость не трогается.
			$made = $wpdb->query(
				$wpdb->prepare(
					"INSERT INTO $table (project_id, page_key, enabled, created_at, updated_at) VALUES (%d, %s, 0, %s, %s) ON DUPLICATE KEY UPDATE page_key = page_key",
					$project_id,
					$page->storage_key(),
					$now,
					$now
				)
			);
			if ( false === $made ) {
				return Rest\Base::db_error();
			}
		}
		$done = $wpdb->query(
			$wpdb->prepare(
				"INSERT INTO $table (project_id, page_key, enabled, created_at, updated_at) VALUES (%d, %s, %d, %s, %s) ON DUPLICATE KEY UPDATE enabled = VALUES(enabled), updated_at = VALUES(updated_at)",
				$project_id,
				$key,
				$on ? 1 : 0,
				$now,
				$now
			)
		);
		if ( false === $done ) {
			return Rest\Base::db_error();
		}
		return self::shape( $page, $on, self::tab_icons( $project_id )[ $key ] ?? null );
	}

	/**
	 * Включённая страница проекта: строка tool_pages и объект страницы; null, если страницы нет в реестре или она выключена.
	 *
	 * @param int    $project_id Проект.
	 * @param string $key        Страница.
	 * @return array{id:int,project_id:int,key:string,page:Tool_Page}|null
	 */
	public static function instance( int $project_id, string $key ): ?array {
		$page = self::page( $key );
		if ( ! $page ) {
			return null;
		}
		global $wpdb;
		$table = Schema::table( 'tool_pages' );
		$id    = (int) $wpdb->get_var( $wpdb->prepare( "SELECT id FROM $table WHERE project_id = %d AND page_key = %s AND enabled = 1", $project_id, $key ) );
		if ( $id && $page->storage_key() !== $key ) {
			$id = (int) $wpdb->get_var( $wpdb->prepare( "SELECT id FROM $table WHERE project_id = %d AND page_key = %s", $project_id, $page->storage_key() ) );
		}
		return $id ? array(
			'id'         => $id,
			'project_id' => $project_id,
			'key'        => $key,
			'page'       => $page,
		) : null;
	}

	/**
	 * Значения страницы: values (ключ => значение) и meta (ключ => когда и кто изменил), по ключу.
	 *
	 * @param array{id:int} $inst Страница проекта.
	 * @return array{values:array<string,string>,meta:array<string,array{at:?string,by:string}>}
	 */
	public static function values( array $inst ): array {
		$all = self::raw_values( $inst );
		if ( ! isset( $inst['page'] ) || $inst['page']->storage_key() === $inst['page']->key() ) {
			return $all;
		}
		$keep = array_filter( array_keys( $all['values'] ), static fn( $k ) => $inst['page']->exposes( (string) $k ) );
		return array(
			'values' => array_intersect_key( $all['values'], array_flip( $keep ) ),
			'meta'   => array_intersect_key( $all['meta'], array_flip( $keep ) ),
		);
	}

	/**
	 * Все значения строки хранилища страницы, без отбора по странице.
	 *
	 * @param array{id:int} $inst Страница проекта.
	 * @return array{values:array<string,string>,meta:array<string,array{at:?string,by:string}>}
	 */
	private static function raw_values( array $inst ): array {
		global $wpdb;
		$table = Schema::table( 'tool_values' );
		$rows  = $wpdb->get_results( $wpdb->prepare( "SELECT field_key, value, updated_by, updated_at FROM $table WHERE page_id = %d ORDER BY field_key", $inst['id'] ), ARRAY_A );
		return self::pack( $rows ? $rows : array() );
	}

	/**
	 * Записывает значения: ключ => строка (создать или заменить) или null (удалить). Все или ничего.
	 *
	 * @param array{id:int,project_id:int,page:Tool_Page} $inst    Страница проекта.
	 * @param array<string,mixed>                         $changes Изменения.
	 * @param int                                         $user    Кто меняет.
	 * @return array{values:array<string,?string>,meta:array<string,array{at:?string,by:string}>}|\WP_Error
	 */
	public static function write( array $inst, array $changes, int $user ) {
		$clean = self::clean( $inst['page'], $changes );
		if ( is_wp_error( $clean ) ) {
			return $clean;
		}
		$result = Db::transaction(
			static function () use ( $inst, $clean, $user ) {
				$refused = $inst['page']->check_write_for( $inst, $clean, self::stored_keys( $inst ) );
				return $refused ?? self::store( $inst, $clean, $user );
			}
		);
		if ( ! is_wp_error( $result ) && ! empty( $result['values'] ) ) {
			$inst['page']->after_write( $inst, $result['values'] );
		}
		return $result;
	}

	/**
	 * Ключи, которые уже есть на странице.
	 *
	 * @param array{id:int} $inst Страница проекта.
	 * @return list<string>
	 */
	private static function stored_keys( array $inst ): array {
		global $wpdb;
		$table = Schema::table( 'tool_values' );
		return array_map( 'strval', (array) $wpdb->get_col( $wpdb->prepare( "SELECT field_key FROM $table WHERE page_id = %d", $inst['id'] ) ) );
	}

	/**
	 * Выгрузка страницы в Markdown (формат — у страницы).
	 *
	 * @param array{id:int,key:string,page:Tool_Page} $inst    Страница проекта.
	 * @param array<string,mixed>                     $project Проект.
	 * @return array{markdown:string,filename:string}
	 */
	public static function export( array $inst, array $project ): array {
		$values = self::values( $inst )['values'];
		return array(
			'markdown' => $inst['page']->export( $values, $project ),
			'filename' => sprintf( '%s-%d-%s.md', $inst['key'], (int) $project['id'], wp_date( 'Y-m-d' ) ),
		);
	}

	/**
	 * Импорт Markdown: предпросмотр или запись. Новые ключи добавляются; значения, которые уже есть и отличаются,
	 * заменяются только при $overwrite (явное подтверждение владелицы), иначе пропускаются. С ошибками разбора не пишется ничего.
	 * Предпросмотр отдаёт token — отпечаток плана (что добавится и что чем заменится). Запись с $overwrite требует его
	 * и сверяет с планом, пересчитанным под блокировкой строк внутри транзакции: если после предпросмотра данные
	 * изменились, запись отклоняется (409), ничего не затирается. Заменённые старые значения отдаются в backup (.md-копия).
	 *
	 * @param array{id:int,project_id:int,page:Tool_Page} $inst      Страница проекта.
	 * @param string                                      $markdown  Текст.
	 * @param bool                                        $apply     Записать (иначе только предпросмотр).
	 * @param bool                                        $overwrite Заменять отличающиеся значения.
	 * @param int                                         $user      Кто импортирует.
	 * @param string                                      $token     Отпечаток плана из предпросмотра (нужен с $overwrite).
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function import( array $inst, string $markdown, bool $apply, bool $overwrite, int $user, string $token = '' ) {
		$markdown = Sanitizer::strip_invisible( str_replace( "\r\n", "\n", $markdown ) );
		$max      = $inst['page']->import_max();
		if ( Text::length( $markdown ) > $max ) {
			return Db::bad( 'office_tool_import_long', sprintf( 'Текст слишком длинный для импорта: не больше %s знаков. Раздели его на части.', number_format( $max, 0, '', ' ' ) ) );
		}
		$parsed   = $inst['page']->parse( $markdown );
		$errors   = array_values( array_map( 'strval', $parsed['errors'] ?? array() ) );
		$warnings = array_values( array_map( 'strval', $parsed['warnings'] ?? array() ) );
		$incoming = array();
		foreach ( (array) ( $parsed['values'] ?? array() ) as $key => $value ) {
			$key = (string) $key;
			if ( ! self::key_ok( $inst['page'], $key ) ) {
				$errors[] = sprintf( 'Ключ «%s» не подходит этой странице.', Text::line( mb_substr( $key, 0, 100 ) ) );
				continue;
			}
			$value = $inst['page']->clean_value( $key, (string) $value );
			if ( is_wp_error( $value ) ) {
				$msg      = $value->get_error_message();
				$errors[] = false !== strpos( $msg, $key ) ? $msg : sprintf( '%s: %s', $key, $msg );
				continue;
			}
			$incoming[ $key ] = $value;
		}
		if ( count( $incoming ) > self::PAGE_MAX ) {
			$errors[] = sprintf( 'Слишком много полей: не больше %d.', self::PAGE_MAX );
		}

		if ( ! $apply ) {
			$stored  = self::raw_values( $inst )['values'];
			$current = $inst['page']->with_defaults( $stored, array_map( 'strval', array_keys( $incoming ) ) );
			$plan    = self::plan( $inst['page'], $incoming, $current );
			$refused = $inst['page']->check_write_for( $inst, $plan['add'] + $plan['change'] + $plan['fill'], self::stored_keys( $inst ) );
			if ( $refused ) {
				$errors[] = $refused->get_error_message();
			}
			$volume  = array_sum( array_map( array( Text::class, 'length' ), $stored ) ) + self::delta( $plan['add'] + $plan['change'] + $plan['fill'], $stored );
			$page_chars = $inst['page']->page_chars();
			if ( $volume > $page_chars ) {
				$errors[] = sprintf( 'Значения страницы не должны занимать больше %s знаков.', number_format( $page_chars, 0, '', ' ' ) );
			}
			return array(
				'add'      => count( $plan['add'] ),
				'change'   => count( $plan['change'] ),
				'same'     => $plan['same'],
				'keep'     => $plan['keep'],
				'fill'     => count( $plan['fill'] ),
				'fills'    => self::rows_of( $inst['page'], $plan['fill'], $current, $incoming + $current ),
				'add_list' => self::rows_of( $inst['page'], $plan['add'], array(), $incoming + $current ),
				'chg_list' => self::rows_of( $inst['page'], $plan['change'], $current, $incoming + $current ),
				'errors'   => array_slice( $errors, 0, self::PREVIEW_ROWS ),
				'warnings' => array_slice( $warnings, 0, self::PREVIEW_ROWS ),
				'blocked'  => (bool) $errors,
				'token'    => self::plan_token( $plan, $current ),
				'limit'    => $max,
			);
		}
		if ( $errors ) {
			return Db::bad( 'office_tool_import_errors', 'В тексте есть ошибки: исправь их, импорт ничего не записал.' );
		}
		if ( $overwrite && '' === $token ) {
			return Db::bad( 'office_tool_import_token', 'Замена без предпросмотра не выполняется: открой импорт заново и проверь, что будет заменено.' );
		}
		$written = array();
		$result  = Db::transaction(
			static function () use ( $inst, $incoming, $overwrite, $user, $token, &$written ) {
				$stored  = self::lock_current( $inst, array_keys( $incoming ) );
				$current = $inst['page']->with_defaults( $stored, array_map( 'strval', array_keys( $incoming ) ) );
				$plan    = self::plan( $inst['page'], $incoming, $current );
				if ( $overwrite && ! hash_equals( self::plan_token( $plan, $current ), $token ) ) {
					return Db::conflict( 'office_tool_import_stale', 'Данные страницы изменились после предпросмотра. Ничего не заменено: открой импорт заново и проверь список.' );
				}
				$write = $overwrite ? $plan['add'] + $plan['change'] + $plan['fill'] : $plan['add'] + $plan['fill'];
				if ( $write ) {
					$refused = $inst['page']->check_write_for( $inst, $write, self::stored_keys( $inst ) );
					if ( $refused ) {
						return $refused;
					}
					$done = self::store( $inst, $write, $user, true, $stored );
					if ( is_wp_error( $done ) ) {
						return $done;
					}
					$written = $write;
				}
				$backup = null;
				if ( $overwrite && $plan['change'] ) {
					$old     = array_intersect_key( $current, $plan['change'] );
					$project = Projects::get( $inst['project_id'] );
					$backup  = array(
						'markdown' => $inst['page']->backup( $old, array( 'title' => (string) ( $project['title'] ?? '' ) ) + (array) $project ),
						'filename' => sprintf( '%s-%d-%s-before-import.md', $inst['page']->key(), $inst['project_id'], wp_date( 'Y-m-d-His' ) ),
					);
				}
				return array(
					'added'   => count( $plan['add'] ),
					'changed' => $overwrite ? count( $plan['change'] ) : 0,
					'skipped' => $overwrite ? 0 : count( $plan['change'] ),
					'same'    => $plan['same'],
					'kept'    => $plan['keep'],
					'filled'  => count( $overwrite ? array_diff_key( $plan['fill'], $plan['change'] ) : $plan['fill'] ),
					'backup'  => $backup,
				);
			}
		);
		if ( ! is_wp_error( $result ) && $written ) {
			$inst['page']->after_write( $inst, $written );
		}
		return $result;
	}

	/**
	 * Удаляет страницы и значения проекта (при удалении проекта, внутри его транзакции).
	 *
	 * @param int $project_id Проект.
	 */
	/**
	 * Удаляет все сохранённые значения страницы-инструмента (карточки, поля, настройки, цели, этапы, заметки).
	 *
	 * @param array{id:int,project_id:int,key:string,page:Tool_Page} $inst Страница.
	 * @return array{cleared:bool,deleted:int}|\WP_Error
	 */
	/**
	 * Создаёт новую вкладку-инструмент в проекте (типа wall или goal-path) с названием и значком.
	 *
	 * @param int    $project_id Проект.
	 * @param string $type       Тип: wall или goal-path.
	 * @param string $title      Название вкладки (необязательно).
	 * @param string $icon       Значок из ICONS (необязательно).
	 * @param int    $user_id    Автор.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function create_page( int $project_id, string $type, string $title, string $icon, int $user_id, array $initial = array() ) {
		if ( ! in_array( $type, array( 'wall', 'goal-path', 'workouts', 'promo', 'concepts', 'google', 'html' ), true ) ) {
			return Db::bad( 'office_bad_tool_type', 'Неизвестный тип вкладки.' );
		}
		$clean_title = Text::line( $title );
		if ( Text::length( $clean_title ) > 30 ) {
			$clean_title = mb_substr( $clean_title, 0, 30, 'UTF-8' );
		}
		$clean_icon = '' !== $icon && isset( self::ICONS[ $icon ] ) ? $icon : '';
		$key        = $type . '-' . strtolower( wp_generate_password( 6, false, false ) );
		$page       = self::page( $key );
		if ( ! $page ) {
			return Db::bad( 'office_bad_tool_type', 'Не удалось создать вкладку.' );
		}
		$refused = $page->may_enable( $project_id );
		if ( $refused ) {
			return $refused;
		}
		$extra = array();
		if ( $initial ) {
			$cleaned_init = self::clean( $page, $initial );
			if ( is_wp_error( $cleaned_init ) ) {
				return $cleaned_init;
			}
			foreach ( $cleaned_init as $ik => $iv ) {
				if ( null !== $iv && '' !== $iv ) {
					$extra[ $ik ] = $iv;
				}
			}
		}
		$final_title = '' !== $clean_title ? $clean_title : $page->title();
		$final_icon  = '' !== $clean_icon ? $clean_icon : $page->icon();
		return Db::transaction(
			static function () use ( $project_id, $key, $type, $page, $final_title, $clean_title, $final_icon, $clean_icon, $user_id, $extra ) {
				global $wpdb;
				$table = Schema::table( 'tool_pages' );
				$vals  = Schema::table( 'tool_values' );
				$now   = Schema::now();
				Db::ok(
					$wpdb->insert(
						$table,
						array(
							'project_id' => $project_id,
							'page_key'   => $key,
							'enabled'    => 1,
							'created_at' => $now,
							'updated_at' => $now,
						)
					)
				);
				$page_id = (int) $wpdb->insert_id;
				$seed    = array();
				if ( '' !== $clean_title ) {
					$seed['cfg.tab']   = $clean_title;
					$seed['cfg.title'] = $clean_title;
				}
				if ( '' !== $clean_icon ) {
					$seed['cfg.icon'] = $clean_icon;
				}
				foreach ( $extra as $ek => $ev ) {
					$seed[ $ek ] = $ev;
				}
				foreach ( $seed as $fk => $val ) {
					Db::ok(
						$wpdb->insert(
							$vals,
							array(
								'page_id'    => $page_id,
								'project_id' => $project_id,
								'field_key'  => $fk,
								'value'      => $val,
								'updated_by' => $user_id,
								'updated_at' => $now,
							)
						)
					);
				}
				Nodes::touch( $project_id );
				return array(
					'key'     => $key,
					'type'    => $type,
					'title'   => $final_title,
					'note'    => $page->note(),
					'icon'    => $final_icon,
					'enabled' => true,
					'url'     => home_url( '/project/' . $project_id . '/tool/' . $key . '/' ),
				);
			}
		);
	}

	/**
	 * Полностью удаляет вкладку-инструмент и все её данные (tool_values, Step_Links, tool_pages).
	 *
	 * @param array{id:int,project_id:int,key:string,page:Tool_Page} $inst Страница.
	 * @return array{deleted:bool,key:string}|\WP_Error
	 */
	public static function delete_page( array $inst ) {
		$pid    = (int) $inst['project_id'];
		$key    = (string) $inst['key'];
		$others = count( array_filter( self::enabled( $pid ), static fn( $p ) => $p['key'] !== $key ) );
		if ( self::tabs_left( self::hidden_tabs( $pid ), $others ) < 1 ) {
			return Db::bad( 'office_last_tab', 'Нужна хотя бы одна вкладка. Эту удалить нельзя.' );
		}
		return Db::transaction(
			static function () use ( $inst, $pid, $key ) {
				global $wpdb;
				Db::ok( $wpdb->delete( Schema::table( 'tool_values' ), array( 'page_id' => (int) $inst['id'] ), array( '%d' ) ) );
				if ( Step_Links::is_page( $key ) ) {
					Step_Links::delete_for_page( $pid, $key );
				}
				Db::ok( $wpdb->delete( Schema::table( 'tool_pages' ), array( 'id' => (int) $inst['id'] ), array( '%d' ) ) );
				Nodes::touch( $pid );
				return array(
					'deleted' => true,
					'key'     => $key,
				);
			}
		);
	}

	public static function clear( array $inst ) {
		return Db::transaction(
			static function () use ( $inst ) {
				global $wpdb;
				$deleted = $wpdb->delete(
					Schema::table( 'tool_values' ),
					array( 'page_id' => (int) $inst['id'] ),
					array( '%d' )
				);
				if ( false === $deleted ) {
					throw new Db_Failure( (string) $wpdb->last_error );
				}
				if ( Step_Links::is_page( (string) $inst['key'] ) ) {
					Step_Links::delete_for_page( (int) $inst['project_id'], (string) $inst['key'] );
				}
				Nodes::touch( (int) $inst['project_id'] );
				return array(
					'cleared' => true,
					'deleted' => (int) $deleted,
				);
			}
		);
	}

	public static function delete_for_project( int $project_id ): void {
		global $wpdb;
		Step_Links::delete_for_project( $project_id );
		Db::ok( $wpdb->delete( Schema::table( 'tool_values' ), array( 'project_id' => $project_id ), array( '%d' ) ) );
		Db::ok( $wpdb->delete( Schema::table( 'tool_pages' ), array( 'project_id' => $project_id ), array( '%d' ) ) );
	}

	/**
	 * Простой текст для значения: без невидимых и управляющих символов, переносы строк — \n, табуляция — пробел.
	 *
	 * @param string $value Строка.
	 */
	public static function plain( string $value ): string {
		$value = Sanitizer::strip_invisible( str_replace( array( "\r\n", "\r", "\t" ), array( "\n", "\n", ' ' ), $value ) );
		$value = str_replace( array( "\u{2028}", "\u{2029}" ), "\n", $value );
		return (string) preg_replace( '/[^\P{Cc}\n]+/u', '', $value );
	}

	/**
	 * Ключ подходит и общему правилу (латиница в нижнем регистре, цифры и . _ - : /, до 100 знаков: столбец сравнивает без учёта
	 * регистра), и правилу страницы.
	 *
	 * @param Tool_Page $page Страница.
	 * @param string    $key  Ключ.
	 */
	private static function key_ok( Tool_Page $page, string $key ): bool {
		return 1 === preg_match( '#^[a-z0-9][a-z0-9._:/-]{0,99}$#D', $key ) && $page->valid_key( $key );
	}

	/**
	 * Проверяет ключи и значения запроса.
	 *
	 * @param Tool_Page           $page    Страница.
	 * @param array<string,mixed> $changes Изменения.
	 * @return array<string,?string>|\WP_Error
	 */
	private static function clean( Tool_Page $page, array $changes ) {
		if ( count( $changes ) > self::BATCH_MAX ) {
			return Db::bad( 'office_tool_batch', sprintf( 'За раз — не больше %d полей.', self::BATCH_MAX ) );
		}
		$clean = array();
		foreach ( $changes as $key => $value ) {
			$key = (string) $key;
			if ( ! self::key_ok( $page, $key ) ) {
				return Db::bad( 'office_tool_key', sprintf( 'Ключ «%s» не подходит этой странице.', Text::line( mb_substr( $key, 0, 100 ) ) ) );
			}
			if ( null === $value ) {
				$clean[ $key ] = null;
				continue;
			}
			if ( ! is_string( $value ) ) {
				return Db::bad( 'office_tool_value', sprintf( 'Поле «%s»: значение должно быть строкой.', $key ) );
			}
			$value = $page->clean_value( $key, $value );
			if ( is_wp_error( $value ) ) {
				return $value;
			}
			$clean[ $key ] = $value;
		}
		return $clean;
	}

	/**
	 * Текущие значения указанных ключей с блокировкой строк (внутри транзакции).
	 *
	 * @param array{id:int} $inst Страница проекта.
	 * @param list<string>  $keys Ключи.
	 * @return array<string,string>
	 */
	private static function lock_current( array $inst, array $keys ): array {
		global $wpdb;
		$table   = Schema::table( 'tool_values' );
		$current = array();
		foreach ( array_chunk( array_map( 'strval', $keys ), 500 ) as $chunk ) {
			$marks = implode( ',', array_fill( 0, count( $chunk ), '%s' ) );
			$rows  = $wpdb->get_results(
				$wpdb->prepare( "SELECT field_key, value FROM $table WHERE page_id = %d AND field_key IN ($marks) FOR UPDATE", array_merge( array( $inst['id'] ), $chunk ) ),
				ARRAY_A
			);
			foreach ( $rows ? $rows : array() as $r ) {
				$current[ (string) $r['field_key'] ] = (string) $r['value'];
			}
		}
		return $current;
	}

	/**
	 * План импорта: что добавится, что отличается от текущего, сколько совпадает и сколько отличающегося страница не даёт менять
	 * (Tool_Page::import_keeps: заполненное владелицей остаётся как есть, «Заменить» его не касается).
	 *
	 * @param Tool_Page            $page     Страница.
	 * @param array<string,string> $incoming Проверенные значения из текста.
	 * @param array<string,string> $current  Текущие значения.
	 * @return array{add:array<string,string>,change:array<string,string>,same:int,keep:int,fill:array<string,string>}
	 */
	private static function plan( Tool_Page $page, array $incoming, array $current ): array {
		$plan = array(
			'add'    => array(),
			'change' => array(),
			'same'   => 0,
			'keep'   => 0,
			'fill'   => array(),
		);
		foreach ( $incoming as $key => $value ) {
			$key = (string) $key;
			if ( ! array_key_exists( $key, $current ) ) {
				$plan['add'][ $key ] = $value;
			} elseif ( $current[ $key ] === $value ) {
				++$plan['same'];
			} else {
				$fill = $page->import_fill( $key, $current[ $key ], $value );
				$full = $page->import_replace( $key, $current[ $key ], $value );
				if ( null !== $fill ) {
					$plan['fill'][ $key ] = $fill;
				}
				if ( $full === $current[ $key ] ) {
					++$plan['same'];
				} elseif ( $full === $fill ) {
					continue;
				} elseif ( $page->import_keeps( $key ) ) {
					++$plan['keep'];
				} else {
					$plan['change'][ $key ] = $full;
				}
			}
		}
		return $plan;
	}

	/**
	 * Отпечаток плана: ключи, новые значения и старые значения заменяемых полей.
	 *
	 * @param array{add:array<string,string>,change:array<string,string>,same:int,keep:int,fill:array<string,string>} $plan    План.
	 * @param array<string,string>                                                $current Текущие значения.
	 */
	private static function plan_token( array $plan, array $current ): string {
		$add    = $plan['add'];
		$fill   = $plan['fill'];
		$change = array();
		foreach ( $plan['change'] as $key => $value ) {
			$change[ $key ] = array( $current[ $key ], $value );
		}
		ksort( $add );
		ksort( $change );
		ksort( $fill );
		return hash( 'sha256', serialize( array( $add, $change, $fill ) ) );
	}

	/**
	 * Как изменится суммарная длина значений страницы, если записать $write.
	 *
	 * @param array<string,?string> $write   Новые значения (null — удалить).
	 * @param array<string,string>  $current Текущие значения.
	 */
	private static function delta( array $write, array $current ): int {
		$delta = 0;
		foreach ( $write as $key => $value ) {
			$delta += ( null === $value ? 0 : Text::length( $value ) ) - ( isset( $current[ $key ] ) ? Text::length( $current[ $key ] ) : 0 );
		}
		return $delta;
	}

	/**
	 * Запись внутри транзакции: только то, что действительно меняется. Новые и изменённые значения идут многострочными
	 * INSERT … ON DUPLICATE KEY UPDATE пачками, удаления — IN (…): тысячи полей не превращаются в тысячи запросов.
	 * Активность проекта не двигается: страницы видны только владелице, клиент не должен видеть «Изменено» по скрытой странице.
	 *
	 * @param array{id:int,project_id:int}  $inst    Страница проекта.
	 * @param array<string,?string>         $clean   Проверенные изменения.
	 * @param int                           $user    Кто меняет.
	 * @param bool                          $import  Импорт: в ответе не нужны значения.
	 * @param array<string,string>|null     $current Уже прочитанные под блокировкой значения этих ключей (иначе читаются здесь).
	 * @return array<string,mixed>|\WP_Error
	 */
	private static function store( array $inst, array $clean, int $user, bool $import = false, ?array $current = null ) {
		global $wpdb;
		$table   = Schema::table( 'tool_values' );
		$current = $current ?? self::lock_current( $inst, array_keys( $clean ) );

		$now     = Schema::now();
		$changed = array();
		$delete  = array();
		$upsert  = array();
		$added   = 0;
		foreach ( $clean as $key => $value ) {
			$key = (string) $key;
			$has = array_key_exists( $key, $current );
			if ( null === $value ) {
				if ( $has ) {
					$delete[]        = $key;
					$changed[ $key ] = null;
				}
				continue;
			}
			if ( $has && $current[ $key ] === $value ) {
				continue;
			}
			$upsert[ $key ]  = $value;
			$changed[ $key ] = $value;
			if ( ! $has ) {
				++$added;
			}
		}

		foreach ( array_chunk( $delete, 500 ) as $chunk ) {
			$marks = implode( ',', array_fill( 0, count( $chunk ), '%s' ) );
			Db::ok( $wpdb->query( $wpdb->prepare( "DELETE FROM $table WHERE page_id = %d AND field_key IN ($marks)", array_merge( array( $inst['id'] ), $chunk ) ) ) );
		}
		$rows  = array();
		$bytes = 0;
		foreach ( $upsert as $key => $value ) {
			$rows[ $key ] = $value;
			$bytes       += strlen( $value ) + strlen( (string) $key );
			if ( count( $rows ) >= self::INSERT_ROWS || $bytes >= self::INSERT_BYTES ) {
				self::upsert( $inst, $rows, $user, $now );
				$rows  = array();
				$bytes = 0;
			}
		}
		if ( $rows ) {
			self::upsert( $inst, $rows, $user, $now );
		}

		if ( $added && (int) $wpdb->get_var( $wpdb->prepare( "SELECT COUNT(*) FROM $table WHERE page_id = %d", $inst['id'] ) ) > self::PAGE_MAX ) {
			return Db::bad( 'office_tool_full', sprintf( 'У страницы не больше %d полей.', self::PAGE_MAX ) );
		}
		$page_chars = isset( $inst['page'] ) ? $inst['page']->page_chars() : self::PAGE_CHARS;
		if ( self::delta( $changed, $current ) > 0 && (int) $wpdb->get_var( $wpdb->prepare( "SELECT COALESCE(SUM(CHAR_LENGTH(value)), 0) FROM $table WHERE page_id = %d", $inst['id'] ) ) > $page_chars ) {
			return Db::bad( 'office_tool_full', sprintf( 'Значения страницы не должны занимать больше %s знаков. Удали лишнее или раздели данные.', number_format( $page_chars, 0, '', ' ' ) ) );
		}
		if ( $import ) {
			return array( 'values' => array() );
		}
		$by   = Text::person( get_userdata( $user ) );
		$meta = array();
		foreach ( $changed as $key => $value ) {
			$meta[ $key ] = null === $value ? array(
				'at' => null,
				'by' => '',
			) : array(
				'at' => Db::iso( $now ),
				'by' => $by,
			);
		}
		return array(
			'values' => $changed,
			'meta'   => $meta,
		);
	}

	/**
	 * Один многострочный INSERT … ON DUPLICATE KEY UPDATE.
	 *
	 * @param array{id:int,project_id:int} $inst Страница проекта.
	 * @param array<string,string>         $rows Ключ => значение.
	 * @param int                          $user Кто меняет.
	 * @param string                       $now  Время.
	 */
	private static function upsert( array $inst, array $rows, int $user, string $now ): void {
		global $wpdb;
		$table = Schema::table( 'tool_values' );
		$marks = implode( ',', array_fill( 0, count( $rows ), '(%d,%d,%s,%s,%d,%s)' ) );
		$args  = array();
		foreach ( $rows as $key => $value ) {
			array_push( $args, $inst['id'], $inst['project_id'], (string) $key, $value, $user, $now );
		}
		Db::ok(
			$wpdb->query(
				$wpdb->prepare(
					"INSERT INTO $table (page_id, project_id, field_key, value, updated_by, updated_at) VALUES $marks ON DUPLICATE KEY UPDATE value = VALUES(value), updated_by = VALUES(updated_by), updated_at = VALUES(updated_at)",
					$args
				)
			)
		);
	}

	/**
	 * Ответ values: значения и кто когда изменил.
	 *
	 * @param list<array<string,mixed>> $rows Строки.
	 * @return array{values:array<string,string>,meta:array<string,array{at:?string,by:string}>}
	 */
	private static function pack( array $rows ): array {
		$names  = array();
		$values = array();
		$meta   = array();
		foreach ( $rows as $r ) {
			$key = (string) $r['field_key'];
			$uid = (int) $r['updated_by'];
			if ( ! isset( $names[ $uid ] ) ) {
				$names[ $uid ] = Text::person( get_userdata( $uid ) );
			}
			$values[ $key ] = (string) $r['value'];
			$meta[ $key ]   = array(
				'at' => Db::iso( (string) $r['updated_at'] ),
				'by' => $names[ $uid ],
			);
		}
		return array(
			'values' => $values,
			'meta'   => $meta,
		);
	}

	/**
	 * Первые строки для предпросмотра (подпись и значение — как их показывает страница).
	 *
	 * @param Tool_Page            $page Страница.
	 * @param array<string,string> $list Новые значения.
	 * @param array<string,string> $old  Текущие значения.
	 * @return list<array{key:string,value:string,old?:string}>
	 */
	private static function rows_of( Tool_Page $page, array $list, array $old, array $context = array() ): array {
		$out = array();
		foreach ( array_slice( $list, 0, self::PREVIEW_ROWS, true ) as $key => $value ) {
			$key = (string) $key;
			if ( isset( $old[ $key ] ) ) {
				$diff = $page->describe_diff( $key, $old[ $key ], $value, $context );
				$row  = array(
					'key'   => $diff[0],
					'old'   => mb_substr( $diff[1], 0, 300 ),
					'value' => mb_substr( $diff[2], 0, 300 ),
				);
			} else {
				$shown = $page->describe( $key, $value );
				$row   = array(
					'key'   => $shown[0],
					'value' => mb_substr( $shown[1], 0, 300 ),
				);
			}
			$out[] = $row;
		}
		return $out;
	}

	/**
	 * Ответ о странице.
	 *
	 * @param Tool_Page   $page Страница.
	 * @param bool        $on   Включена ли.
	 * @param string|null $icon Свой значок страницы в проекте (cfg.icon); null — значок по умолчанию.
	 * @return array{key:string,title:string,note:string,icon:string,enabled:bool}
	 */
	private static function shape( Tool_Page $page, bool $on, ?string $icon = null ): array {
		return array(
			'key'     => $page->key(),
			'title'   => $page->title(),
			'note'    => $page->note(),
			'icon'    => $icon ?? $page->icon(),
			'enabled' => $on,
		);
	}
}
