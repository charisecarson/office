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

	public const VERSION = 2;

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

			if ( $from < 1 ) {
				self::seed_groups();
			}

			Roles::install();
			update_option( self::OPTION, self::VERSION, true );
		} finally {
			delete_option( self::LOCK );
		}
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

		$sql = array(
			"CREATE TABLE $nodes (
  id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  project_id bigint(20) unsigned NOT NULL DEFAULT 0,
  parent_id bigint(20) unsigned DEFAULT NULL,
  depth smallint(5) unsigned NOT NULL DEFAULT 0,
  title varchar(255) NOT NULL DEFAULT '',
  status varchar(20) DEFAULT NULL,
  flag varchar(10) DEFAULT NULL,
  group_id bigint(20) unsigned DEFAULT NULL,
  position int(11) NOT NULL DEFAULT 0,
  board_position int(11) NOT NULL DEFAULT 0,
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
  position int(11) NOT NULL DEFAULT 0,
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
  position int(11) NOT NULL DEFAULT 0,
  created_at datetime NOT NULL,
  updated_at datetime NOT NULL,
  PRIMARY KEY  (id),
  KEY checklist_id (checklist_id),
  KEY note_id (note_id)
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
