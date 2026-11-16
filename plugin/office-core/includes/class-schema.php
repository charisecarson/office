<?php
/**
 * Таблицы и версия схемы.
 *
 * @package Office\Core
 */

namespace Office\Core;

defined( 'ABSPATH' ) || exit;

/**
 * Создаёт и обновляет таблицы. Версия хранится в опции, при загрузке схема догоняется сама.
 */
final class Schema {

	public const VERSION = 15;

	/**
	 * Полнотекстовые индексы: таблица => [имя индекса, столбцы по порядку].
	 */
	private const FULLTEXT = array(
		'notes'        => array( 'ft_text', 'title, content_text' ),
		'nodes'        => array( 'ft_title', 'title' ),
		'prompt_items' => array( 'ft_prompt', 'title, text' ),
	);

	private const OPTION = 'office_db_version';
	private const LOCK   = 'office_db_lock';

	/**
	 * Имя таблицы с префиксом.
	 *
	 * @param string $name Короткое имя.
	 */
	public static function table( string $name ): string {
		global $wpdb;
		return $wpdb->prefix . 'office_' . $name;
	}

	/**
	 * Текущее время в UTC для полей DATETIME.
	 */
	public static function now(): string {
		return gmdate( 'Y-m-d H:i:s' );
	}

	/**
	 * Номер схемы в базе.
	 */
	public static function installed_version(): int {
		return (int) get_option( self::OPTION, 0 );
	}

	/**
	 * Догоняет схему, если версия в базе старше кода.
	 */
	public static function maybe_upgrade(): void {
		if ( self::installed_version() >= self::VERSION ) {
			return;
		}
		self::upgrade();
	}

	/**
	 * Обновляет схему под блокировкой, чтобы два запроса не делали это одновременно.
	 */
	public static function upgrade(): void {
		if ( ! add_option( self::LOCK, time(), '', false ) ) {
			$started = (int) get_option( self::LOCK, 0 );
			if ( time() - $started < 120 ) {
				return;
			}
			update_option( self::LOCK, time(), false );
		}

		try {
			$from = self::installed_version();
			self::create_tables();
			self::ensure_fulltext();

			if ( $from < 1 ) {
				self::seed_groups();
			}
			if ( $from >= 1 && $from < 13 ) {
				Projects::seed_positions();
			}
			if ( $from < 15 ) {
				Categories::seed();
			}

			Roles::install();
			update_option( self::OPTION, self::VERSION, true );
		} finally {
			delete_option( self::LOCK );
		}
	}

	/**
	 * Полнотекстовые индексы поиска: их определения в dbDelta не входят, потому что dbDelta не умеет менять индекс
	 * (DECISIONS № 117, 209). Создаются явно и только если их ещё нет, поэтому вызов безопасно повторять.
	 */
	public static function ensure_fulltext(): void {
		global $wpdb;
		foreach ( self::FULLTEXT as $table => $index ) {
			$name = self::table( $table );
			if ( self::has_index( $name, $index[0] ) ) {
				continue;
			}
			$sql = "ALTER TABLE $name ADD FULLTEXT KEY {$index[0]} ({$index[1]})";
			// ALGORITHM=COPY перестраивает таблицу целиком. Обычный ALTER на месте после удаления прежнего индекса оставляет новый
			// пустым: строки не токенизируются, а запрос отвечает без ошибки и без результатов (проверено на стенде, DECISIONS № 211).
			// phpcs:ignore WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared, WordPress.DB.PreparedSQL.NotPrepared
			$wpdb->query( $sql . ', ALGORITHM=COPY' );
			if ( '' !== $wpdb->last_error ) {
				// phpcs:ignore WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.NotPrepared
				$wpdb->query( $sql );
			}
			if ( '' !== $wpdb->last_error ) {
				// Без индекса поиск работает через LIKE, поэтому схема от этого не останавливается.
				error_log( 'office-core: не создан полнотекстовый индекс ' . $index[0] . ': ' . $wpdb->last_error ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
			}
		}
	}

	/**
	 * Есть ли индекс у таблицы.
	 *
	 * @param string $table Полное имя таблицы.
	 * @param string $index Имя индекса.
	 */
	private static function has_index( string $table, string $index ): bool {
		global $wpdb;
		// phpcs:ignore WordPress.DB.DirectDatabaseQuery
		return (bool) $wpdb->get_var( $wpdb->prepare( "SHOW INDEX FROM $table WHERE Key_name = %s", $index ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
	}

	/**
	 * Состояние поиска для настроек: есть ли индексы и какой минимальный размер слова в них.
	 *
	 * @return array{ready:bool,missing:list<string>,min_token:int}
	 */
	public static function fulltext_status(): array {
		$missing = array();
		foreach ( self::FULLTEXT as $table => $index ) {
			if ( ! self::has_index( self::table( $table ), $index[0] ) ) {
				$missing[] = $index[0];
			}
		}
		return array(
			'ready'     => ! $missing,
			'missing'   => $missing,
			'min_token' => Search::min_token(),
		);
	}

	/**
	 * Создаёт или догоняет все таблицы через dbDelta.
	 */
	private static function create_tables(): void {
		global $wpdb;
		require_once ABSPATH . 'wp-admin/includes/upgrade.php';

		$c = $wpdb->get_charset_collate();

		$nodes      = self::table( 'nodes' );
		$groups     = self::table( 'groups' );
		$notes      = self::table( 'notes' );
		$checklists = self::table( 'checklists' );
		$items      = self::table( 'checklist_items' );
		$files      = self::table( 'files' );
		$members    = self::table( 'project_members' );
		$revisions  = self::table( 'note_revisions' );
		$prompts    = self::table( 'prompt_items' );
		$comments   = self::table( 'comments' );
		$reads      = self::table( 'comment_reads' );
		$notices    = self::table( 'comment_notices' );
		$plan       = self::table( 'plan_items' );
		$plan_steps = self::table( 'plan_steps' );
		$categories = self::table( 'categories' );
		$blocks     = self::table( 'blocks' );
		$marks      = self::table( 'block_marks' );

		$sql = array(
			"CREATE TABLE $nodes (
  id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  project_id bigint(20) unsigned NOT NULL DEFAULT 0,
  parent_id bigint(20) unsigned DEFAULT NULL,
  depth smallint(5) unsigned NOT NULL DEFAULT 0,
  title varchar(255) NOT NULL DEFAULT '',
  status varchar(20) DEFAULT NULL,
  flag varchar(10) DEFAULT NULL,
  color varchar(20) DEFAULT NULL,
  group_id bigint(20) unsigned DEFAULT NULL,
  category_id bigint(20) unsigned DEFAULT NULL,
  due_on date DEFAULT NULL,
  estimate_min int(10) unsigned DEFAULT NULL,
  calendar_off tinyint(1) NOT NULL DEFAULT 0,
  position int(11) NOT NULL DEFAULT 0,
  board_position int(11) NOT NULL DEFAULT 0,
  has_board tinyint(1) NOT NULL DEFAULT 0,
  client_hidden tinyint(1) NOT NULL DEFAULT 0,
  is_pinned tinyint(1) NOT NULL DEFAULT 0,
  is_archived tinyint(1) NOT NULL DEFAULT 0,
  archived_at datetime DEFAULT NULL,
  activity_at datetime DEFAULT NULL,
  created_by bigint(20) unsigned NOT NULL DEFAULT 0,
  created_at datetime NOT NULL,
  updated_at datetime NOT NULL,
  PRIMARY KEY  (id),
  KEY project_id (project_id),
  KEY parent_id (parent_id),
  KEY group_id (group_id)
) $c;",
			"CREATE TABLE $groups (
  id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  name varchar(100) NOT NULL DEFAULT '',
  position int(11) NOT NULL DEFAULT 0,
  PRIMARY KEY  (id)
) $c;",
			"CREATE TABLE $notes (
  id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  scope varchar(10) NOT NULL DEFAULT 'task',
  project_id bigint(20) unsigned DEFAULT NULL,
  node_id bigint(20) unsigned DEFAULT NULL,
  title varchar(255) DEFAULT NULL,
  card_type varchar(10) DEFAULT NULL,
  content_html longtext NOT NULL,
  content_md longtext NOT NULL,
  content_text longtext NOT NULL,
  is_pinned tinyint(1) NOT NULL DEFAULT 0,
  client_visible tinyint(1) NOT NULL DEFAULT 0,
  position int(11) NOT NULL DEFAULT 0,
  section_id bigint(20) unsigned NOT NULL DEFAULT 0,
  created_by bigint(20) unsigned NOT NULL DEFAULT 0,
  created_at datetime NOT NULL,
  updated_at datetime NOT NULL,
  PRIMARY KEY  (id),
  KEY project_id (project_id),
  KEY node_id (node_id)
) $c;",
			"CREATE TABLE $checklists (
  id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  node_id bigint(20) unsigned NOT NULL DEFAULT 0,
  title varchar(255) NOT NULL DEFAULT '',
  position int(11) NOT NULL DEFAULT 0,
  created_at datetime NOT NULL,
  updated_at datetime NOT NULL,
  PRIMARY KEY  (id),
  KEY node_id (node_id)
) $c;",
			"CREATE TABLE $items (
  id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  checklist_id bigint(20) unsigned NOT NULL DEFAULT 0,
  text varchar(1000) NOT NULL DEFAULT '',
  is_done tinyint(1) NOT NULL DEFAULT 0,
  done_at datetime DEFAULT NULL,
  note_id bigint(20) unsigned DEFAULT NULL,
  task_id bigint(20) unsigned DEFAULT NULL,
  position int(11) NOT NULL DEFAULT 0,
  created_at datetime NOT NULL,
  updated_at datetime NOT NULL,
  PRIMARY KEY  (id),
  KEY checklist_id (checklist_id),
  KEY note_id (note_id),
  KEY task_id (task_id)
) $c;",
			"CREATE TABLE $files (
  id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  project_id bigint(20) unsigned DEFAULT NULL,
  node_id bigint(20) unsigned DEFAULT NULL,
  note_id bigint(20) unsigned DEFAULT NULL,
  token char(32) NOT NULL DEFAULT '',
  original_name varchar(255) NOT NULL DEFAULT '',
  mime_type varchar(100) NOT NULL DEFAULT '',
  size_bytes bigint(20) unsigned NOT NULL DEFAULT 0,
  is_image tinyint(1) NOT NULL DEFAULT 0,
  created_by bigint(20) unsigned NOT NULL DEFAULT 0,
  created_at datetime NOT NULL,
  PRIMARY KEY  (id),
  KEY project_id (project_id),
  KEY node_id (node_id),
  KEY note_id (note_id)
) $c;",
			"CREATE TABLE $members (
  project_id bigint(20) unsigned NOT NULL,
  user_id bigint(20) unsigned NOT NULL,
  role varchar(20) NOT NULL DEFAULT 'client',
  created_at datetime NOT NULL,
  PRIMARY KEY  (project_id,user_id),
  KEY user_id (user_id)
) $c;",
			"CREATE TABLE $revisions (
  id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  note_id bigint(20) unsigned NOT NULL DEFAULT 0,
  title varchar(255) DEFAULT NULL,
  content_html longtext NOT NULL,
  content_md longtext NOT NULL,
  created_by bigint(20) unsigned NOT NULL DEFAULT 0,
  created_at datetime NOT NULL,
  PRIMARY KEY  (id),
  KEY note_id (note_id)
) $c;",
			"CREATE TABLE $comments (
  id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  project_id bigint(20) unsigned NOT NULL DEFAULT 0,
  node_id bigint(20) unsigned NOT NULL DEFAULT 0,
  author_id bigint(20) unsigned NOT NULL DEFAULT 0,
  content_html longtext NOT NULL,
  created_at datetime NOT NULL,
  updated_at datetime NOT NULL,
  PRIMARY KEY  (id),
  KEY node_id (node_id),
  KEY project_id (project_id)
) $c;",
			"CREATE TABLE $reads (
  user_id bigint(20) unsigned NOT NULL,
  node_id bigint(20) unsigned NOT NULL,
  last_read_id bigint(20) unsigned NOT NULL DEFAULT 0,
  PRIMARY KEY  (user_id,node_id),
  KEY node_id (node_id)
) $c;",
			"CREATE TABLE $notices (
  node_id bigint(20) unsigned NOT NULL,
  user_id bigint(20) unsigned NOT NULL,
  last_sent_at datetime NOT NULL,
  last_sent_id bigint(20) unsigned NOT NULL DEFAULT 0,
  PRIMARY KEY  (node_id,user_id)
) $c;",
			"CREATE TABLE $prompts (
  id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  node_id bigint(20) unsigned NOT NULL DEFAULT 0,
  kind varchar(10) NOT NULL DEFAULT 'private',
  title varchar(255) NOT NULL DEFAULT '',
  text longtext NOT NULL,
  is_used tinyint(1) NOT NULL DEFAULT 0,
  used_at datetime DEFAULT NULL,
  is_improved tinyint(1) NOT NULL DEFAULT 0,
  improved_at datetime DEFAULT NULL,
  chat_url varchar(2000) NOT NULL DEFAULT '',
  note text NOT NULL,
  position int(11) NOT NULL DEFAULT 0,
  created_at datetime NOT NULL,
  updated_at datetime NOT NULL,
  PRIMARY KEY  (id),
  KEY node_id (node_id)
) $c;",
			"CREATE TABLE $plan (
  id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  user_id bigint(20) unsigned NOT NULL DEFAULT 0,
  title varchar(255) NOT NULL DEFAULT '',
  sector varchar(5) NOT NULL DEFAULT 'plan',
  is_done tinyint(1) NOT NULL DEFAULT 0,
  category_id bigint(20) unsigned DEFAULT NULL,
  due_on date DEFAULT NULL,
  estimate_min int(10) unsigned DEFAULT NULL,
  position int(11) NOT NULL DEFAULT 0,
  created_at datetime NOT NULL,
  PRIMARY KEY  (id),
  KEY user_id (user_id)
) $c;",
			"CREATE TABLE $plan_steps (
  id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  item_id bigint(20) unsigned NOT NULL DEFAULT 0,
  text varchar(1000) NOT NULL DEFAULT '',
  is_done tinyint(1) NOT NULL DEFAULT 0,
  position int(11) NOT NULL DEFAULT 0,
  PRIMARY KEY  (id),
  KEY item_id (item_id)
) $c;",
			"CREATE TABLE $categories (
  id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  name varchar(100) NOT NULL DEFAULT '',
  position int(11) NOT NULL DEFAULT 0,
  PRIMARY KEY  (id)
) $c;",
			"CREATE TABLE $blocks (
  id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  user_id bigint(20) unsigned NOT NULL DEFAULT 0,
  node_id bigint(20) unsigned DEFAULT NULL,
  item_id bigint(20) unsigned DEFAULT NULL,
  day date NOT NULL,
  day_end date DEFAULT NULL,
  start_min smallint(5) unsigned DEFAULT NULL,
  duration_min smallint(5) unsigned DEFAULT NULL,
  repeat_kind varchar(10) DEFAULT NULL,
  repeat_n smallint(5) unsigned DEFAULT NULL,
  repeat_days tinyint(3) unsigned DEFAULT NULL,
  repeat_until date DEFAULT NULL,
  position int(11) NOT NULL DEFAULT 0,
  is_done tinyint(1) NOT NULL DEFAULT 0,
  done_at datetime DEFAULT NULL,
  moved int(10) unsigned NOT NULL DEFAULT 0,
  created_at datetime NOT NULL,
  updated_at datetime NOT NULL,
  PRIMARY KEY  (id),
  KEY user_day (user_id,day),
  KEY node_id (node_id),
  KEY item_id (item_id)
) $c;",
			"CREATE TABLE $marks (
  id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  block_id bigint(20) unsigned NOT NULL DEFAULT 0,
  day date NOT NULL,
  state varchar(10) NOT NULL DEFAULT 'done',
  PRIMARY KEY  (id),
  UNIQUE KEY block_day (block_id,day)
) $c;",
		);

		dbDelta( $sql );
	}

	/**
	 * Четыре группы по умолчанию. Только при первой установке.
	 */
	private static function seed_groups(): void {
		global $wpdb;
		$table = self::table( 'groups' );

		// phpcs:ignore WordPress.DB.DirectDatabaseQuery
		if ( (int) $wpdb->get_var( "SELECT COUNT(*) FROM $table" ) > 0 ) { // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
			return;
		}

		foreach ( array( 'Клиентские', 'Свои', 'Обучение', 'Другое' ) as $i => $name ) {
			// phpcs:ignore WordPress.DB.DirectDatabaseQuery
			$wpdb->insert(
				$table,
				array(
					'name'     => $name,
					'position' => $i + 1,
				),
				array( '%s', '%d' )
			);
		}
	}
}
