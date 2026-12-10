<?php
/**
 * Письма о комментариях: владелице о комментариях клиентов и клиенту об ответах (DECISIONS № 294, 298).
 *
 * @package Office\Core
 */

namespace Office\Core;

defined( 'ABSPATH' ) || exit;

// phpcs:disable WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared, WordPress.DB.PreparedSQL.NotPrepared -- свои таблицы, имена из Schema::table(), списки id приведены к int.

/**
 * Первый комментарий уходит письмом сразу и открывает окно в 30 минут по паре «задача — получатель»; что пришло в окне,
 * уходит одним письмом, когда окно закроется (wp-cron). Если получатель к тому времени всё прочитал, письма нет.
 */
final class Comment_Mail {

	public const WINDOW_DEFAULT = 1800;
	public const HOOK           = 'office_comment_digest';
	public const META_CLIENT    = 'office_mail_replies';
	private const EXCERPT       = 200;

	/**
	 * Потолок писем одному получателю за час (№ 305): комментарии в десятках задач сразу не должны засыпать почту и портить
	 * репутацию домена у хостинга. Письмо сверх потолка не уходит; непрочитанное видно в приложении.
	 */
	public const HOURLY_MAX = 20;

	/**
	 * Подключает отложенную отправку.
	 */
	public static function register(): void {
		add_action( self::HOOK, array( self::class, 'digest' ), 10, 2 );
	}

	/**
	 * Окно между письмами по одной задаче, секунд.
	 */
	public static function window(): int {
		return max( 0, (int) apply_filters( 'office_comment_mail_window', self::WINDOW_DEFAULT ) );
	}

	/**
	 * Включены ли письма владелице (настройка, по умолчанию да).
	 */
	public static function owner_enabled(): bool {
		return '0' !== (string) get_option( 'office_comment_mail', '1' );
	}

	/**
	 * Включены ли письма клиенту об ответах (по умолчанию да).
	 *
	 * @param int $user_id Клиент.
	 */
	public static function client_enabled( int $user_id ): bool {
		return '0' !== (string) get_user_meta( $user_id, self::META_CLIENT, true );
	}

	/**
	 * Новый комментарий: письмо сразу или отложенное, каждому получателю по своему окну.
	 *
	 * @param int                 $comment_id Комментарий.
	 * @param array<string,mixed> $node       Задача.
	 * @param int                 $author_id  Автор.
	 */
	public static function notify( int $comment_id, array $node, int $author_id ): void {
		if ( ! Projects::tab_on( (int) $node['project_id'], 'talk' ) ) {
			return;
		}
		foreach ( self::recipients( $node, $author_id ) as $user ) {
			$sent = self::notice( $node['id'], (int) $user->ID );
			if ( ! $sent || time() - strtotime( $sent['last_sent_at'] . ' UTC' ) >= self::window() ) {
				self::send( $node, $user );
				continue;
			}
			$args = array( $node['id'], (int) $user->ID );
			if ( ! wp_next_scheduled( self::HOOK, $args ) ) {
				wp_schedule_single_event( strtotime( $sent['last_sent_at'] . ' UTC' ) + self::window() + 1, self::HOOK, $args );
			}
		}
	}

	/**
	 * Сводное письмо по закрытию окна.
	 *
	 * @param int $node_id Задача.
	 * @param int $user_id Получатель.
	 */
	public static function digest( $node_id, $user_id ): void {
		$node = Nodes::row( (int) $node_id );
		$user = get_userdata( (int) $user_id );
		if ( $node && $user && Projects::tab_on( (int) $node['project_id'], 'talk' ) && office_can_read_node( (int) $user->ID, $node ) ) {
			self::send( $node, $user );
		}
	}

	/**
	 * Получатели письма о комментарии: для клиента — владелица, для владелицы — клиенты проекта, которым задача открыта.
	 *
	 * @param array<string,mixed> $node      Задача.
	 * @param int                 $author_id Автор.
	 * @return list<\WP_User>
	 */
	private static function recipients( array $node, int $author_id ): array {
		if ( ! user_can( $author_id, 'office_manage' ) ) {
			if ( ! self::owner_enabled() ) {
				return array();
			}
			return array_values( array_filter( get_users( array( 'capability' => 'office_manage' ) ), static fn( $u ) => (int) $u->ID !== $author_id && '' !== (string) $u->user_email ) );
		}
		global $wpdb;
		$table = Schema::table( 'project_members' );
		$ids   = $wpdb->get_col( $wpdb->prepare( "SELECT user_id FROM $table WHERE project_id = %d", $node['project_id'] ) );
		$out   = array();
		foreach ( array_map( 'intval', $ids ? $ids : array() ) as $id ) {
			$user = get_userdata( $id );
			if ( $user && '' !== (string) $user->user_email && in_array( Roles::CLIENT, (array) $user->roles, true )
				&& self::client_enabled( $id ) && office_can_read_node( $id, $node ) ) {
				$out[] = $user;
			}
		}
		return $out;
	}

	/**
	 * Письмо со всем, что получатель ещё не видел и что ему не отправляли. Без новых комментариев письма нет.
	 *
	 * @param array<string,mixed> $node Задача.
	 * @param \WP_User            $user Получатель.
	 */
	private static function send( array $node, \WP_User $user ): void {
		global $wpdb;
		$table = Schema::table( 'comments' );
		$uid   = (int) $user->ID;
		$sent  = self::notice( $node['id'], $uid );
		$from  = max( $sent ? $sent['last_sent_id'] : 0, Comments::last_read( $node['id'], $uid ) );
		$rows  = $wpdb->get_results( $wpdb->prepare( "SELECT id, author_id, content_html, created_at FROM $table WHERE node_id = %d AND author_id <> %d AND id > %d ORDER BY id", $node['id'], $uid, $from ), ARRAY_A );
		$top   = (int) $wpdb->get_var( $wpdb->prepare( "SELECT COALESCE(MAX(id), 0) FROM $table WHERE node_id = %d", $node['id'] ) );
		if ( ! $rows ) {
			return;
		}

		$project = Projects::get( $node['project_id'] );
		$place   = Text::line( $node['title'] ) . ' — ' . Text::line( (string) ( $project['title'] ?? '' ) );
		$client  = office_can_manage( $uid ) ? false : true;
		$lines   = array();
		foreach ( $rows as $row ) {
			$author  = get_userdata( (int) $row['author_id'] );
			$when    = wp_date( 'H:i', strtotime( $row['created_at'] . ' UTC' ) );
			$text    = Sanitizer::excerpt( Sanitizer::to_text( $row['content_html'] ), self::EXCERPT );
			$lines[] = ( $author ? Text::person( $author ) : 'Пользователь' ) . ', ' . $when . ': ' . $text;
		}

		if ( 1 === count( $rows ) ) {
			$who     = $author ? Text::person( $author ) : 'Пользователь';
			$subject = $client ? 'Ответ в задаче «' . Text::line( $node['title'] ) . '»' : 'Новый комментарий: ' . $place;
			$body    = $who . ' пишет в задаче «' . Text::line( $node['title'] ) . '» (проект «' . Text::line( (string) ( $project['title'] ?? '' ) ) . "»):\n\n" . Sanitizer::excerpt( Sanitizer::to_text( $rows[0]['content_html'] ), self::EXCERPT );
		} else {
			$subject = 'Новых комментариев: ' . count( $rows ) . '. ' . $place;
			$body    = 'В задаче «' . Text::line( $node['title'] ) . '» (проект «' . Text::line( (string) ( $project['title'] ?? '' ) ) . "») новые комментарии:\n\n" . implode( "\n\n", $lines );
		}
		$body .= "\n\nОткрыть обсуждение: " . Nodes::url( $node ) . "\n\n"
			. ( $client
				? 'Это письмо отправлено автоматически, отвечать на него не нужно: ответ можно написать в офисе.'
				: 'Письма по одной задаче приходят не чаще раза в 30 минут. Отключить их можно в настройках.' );

		if ( ! self::budget( $uid ) ) {
			return;
		}
		if ( ! wp_mail( $user->user_email, $subject, $body ) ) {
			return;
		}

		$wpdb->query(
			$wpdb->prepare(
				'INSERT INTO ' . Schema::table( 'comment_notices' ) . ' (node_id, user_id, last_sent_at, last_sent_id) VALUES (%d, %d, %s, %d) ON DUPLICATE KEY UPDATE last_sent_at = VALUES(last_sent_at), last_sent_id = VALUES(last_sent_id)',
				$node['id'],
				$uid,
				Schema::now(),
				$top
			)
		);
	}

	/**
	 * Расходует одно письмо из часового потолка получателя.
	 *
	 * @param int $user_id Получатель.
	 */
	private static function budget( int $user_id ): bool {
		$key   = 'office_cmt_mail_' . $user_id;
		$state = get_transient( $key );
		$now   = time();
		if ( ! is_array( $state ) || $now - (int) ( $state['since'] ?? 0 ) >= HOUR_IN_SECONDS ) {
			$state = array(
				'since' => $now,
				'n'     => 0,
			);
		}
		if ( $state['n'] >= self::HOURLY_MAX ) {
			return false;
		}
		++$state['n'];
		set_transient( $key, $state, HOUR_IN_SECONDS );
		return true;
	}

	/**
	 * Когда и до какого комментария получателю уже писали.
	 *
	 * @param int $node_id Задача.
	 * @param int $user_id Получатель.
	 * @return array{last_sent_at:string,last_sent_id:int}|null
	 */
	private static function notice( int $node_id, int $user_id ): ?array {
		global $wpdb;
		$row = $wpdb->get_row( $wpdb->prepare( 'SELECT last_sent_at, last_sent_id FROM ' . Schema::table( 'comment_notices' ) . ' WHERE node_id = %d AND user_id = %d', $node_id, $user_id ), ARRAY_A );
		return $row ? array(
			'last_sent_at' => (string) $row['last_sent_at'],
			'last_sent_id' => (int) $row['last_sent_id'],
		) : null;
	}
}
