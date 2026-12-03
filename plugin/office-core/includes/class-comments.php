<?php
/**
 * Комментарии под задачей и подзадачей: переписка владелицы и клиентов проекта (DECISIONS № 292–302).
 *
 * @package Office\Core
 */

namespace Office\Core;

defined( 'ABSPATH' ) || exit;

// phpcs:disable WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared, WordPress.DB.PreparedSQL.NotPrepared -- свои таблицы, имена из Schema::table(), списки id приведены к int.

/**
 * Комментарии, «прочитано» по пользователям и узлам, счётчики непрочитанного.
 */
final class Comments {

	/**
	 * Потолок размера одного комментария, знаков HTML: предохранитель, а не лимит для людей (№ 293).
	 */
	public const MAX = 100000;

	/**
	 * Предохранитель частоты (№ 305): не больше стольких комментариев от одного пользователя за окно. Человек до него не дойдёт.
	 */
	public const RATE_MAX    = 60;
	public const RATE_WINDOW = 600;

	/**
	 * Узел, в котором можно вести переписку: задача или подзадача, читаемая пользователем и не в архиве.
	 *
	 * @param int  $node_id Узел.
	 * @param int  $user_id Пользователь.
	 * @param bool $write   Для записи: архивный узел владелице открыт на чтение, но не на запись.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function target( int $node_id, int $user_id, bool $write = false ) {
		$node = Nodes::row( $node_id );
		if ( ! $node || ! office_can_read_node( $user_id, $node ) ) {
			return Rest\Base::not_found( 'Задача не найдена. Обнови страницу.' );
		}
		if ( $node['depth'] < 2 ) {
			return Db::bad( 'office_bad_target', 'Обсуждение есть у задач и подзадач.' );
		}
		if ( $write && Nodes::is_hidden( $node ) ) {
			return Db::conflict( 'office_archived', 'Это в архиве. Сначала верни.' );
		}
		$gate = self::gate( (int) $node['project_id'], $user_id, $write );
		return is_wp_error( $gate ) ? $gate : $node;
	}

	/**
	 * Обсуждения выключены в настройках проекта (DECISIONS № 882): писать, править и удалять нельзя никому, клиенту закрыто и чтение.
	 * Владелица читает и отмечает прочитанным; данные не удаляются.
	 *
	 * @param int  $project_id Проект.
	 * @param int  $user_id    Пользователь.
	 * @param bool $write      Операция меняет комментарии.
	 * @return true|\WP_Error
	 */
	private static function gate( int $project_id, int $user_id, bool $write ) {
		if ( Projects::tab_on( $project_id, 'talk' ) || ( ! $write && office_can_manage( $user_id ) ) ) {
			return true;
		}
		return Db::conflict( 'office_talk_off', 'Обсуждения в этом проекте отключены. Включить их можно в настройках проекта.' );
	}

	/**
	 * Строка комментария.
	 *
	 * @param int $id Комментарий.
	 * @return array<string,mixed>|null
	 */
	public static function row( int $id ): ?array {
		global $wpdb;
		$table = Schema::table( 'comments' );
		$row   = $wpdb->get_row( $wpdb->prepare( "SELECT id, project_id, node_id, author_id, content_html, created_at, updated_at FROM $table WHERE id = %d", $id ), ARRAY_A );
		return $row ? self::cast( $row ) : null;
	}

	/**
	 * Комментарии узла по порядку, с признаками для читающего: свой, прочитан другой стороной, новый.
	 *
	 * @param int $node_id Узел.
	 * @param int $user_id Читающий.
	 * @return array{items:list<array<string,mixed>>,last_read:int,unread:int}
	 */
	public static function for_node( int $node_id, int $user_id ): array {
		global $wpdb;
		$table = Schema::table( 'comments' );
		$rows  = $wpdb->get_results( $wpdb->prepare( "SELECT id, project_id, node_id, author_id, content_html, created_at, updated_at FROM $table WHERE node_id = %d ORDER BY id", $node_id ), ARRAY_A );
		$rows  = array_map( array( self::class, 'cast' ), $rows ? $rows : array() );

		$last   = self::last_read( $node_id, $user_id );
		$seen   = self::seen_by_side( $node_id );
		$names  = array();
		$items  = array();
		$unread = 0;
		foreach ( $rows as $row ) {
			$author = $row['author_id'];
			if ( ! isset( $names[ $author ] ) ) {
				$user             = get_userdata( $author );
				$names[ $author ] = array(
					'name'   => $user ? Text::person( $user ) : 'Удалённый пользователь',
					'client' => $user ? ! user_can( $user, 'office_manage' ) : false,
				);
			}
			$mine    = $author === $user_id;
			$new     = ! $mine && $row['id'] > $last;
			$unread += $new ? 1 : 0;
			// Прочитан, если другая сторона (владелица для клиента, клиенты для владелицы) дошла до этого комментария.
			$side    = $names[ $author ]['client'] ? 'manage' : 'client';
			$items[] = array(
				'id'         => $row['id'],
				'author'     => array(
					'id'     => $author,
					'name'   => $names[ $author ]['name'],
					'client' => $names[ $author ]['client'],
				),
				'html'       => $row['content_html'],
				'view'       => Sanitizer::render( $row['content_html'] ),
				'mine'       => $mine,
				'new'        => $new,
				'read'       => $seen[ $side ] >= $row['id'],
				'created_at' => Db::iso( $row['created_at'] ),
				'updated_at' => Db::iso( $row['updated_at'] ),
			);
		}
		return array(
			'items'     => $items,
			'last_read' => $last,
			'unread'    => $unread,
		);
	}

	/**
	 * Новый комментарий.
	 *
	 * @param int    $node_id Задача или подзадача.
	 * @param string $html    HTML от клиента.
	 * @param int    $user_id Автор.
	 * @return array<string,mixed>|\WP_Error Комментарий в формате for_node().
	 */
	public static function create( int $node_id, string $html, int $user_id ) {
		$node = self::target( $node_id, $user_id, true );
		if ( is_wp_error( $node ) ) {
			return $node;
		}
		$html = self::clean( $html );
		if ( is_wp_error( $html ) ) {
			return $html;
		}
		if ( ! self::rate_ok( $user_id ) ) {
			return new \WP_Error( 'office_rate', 'Слишком много комментариев подряд. Подожди несколько минут.', array( 'status' => 429 ) );
		}

		global $wpdb;
		$now = Schema::now();
		$ok  = $wpdb->insert(
			Schema::table( 'comments' ),
			array(
				'project_id'   => $node['project_id'],
				'node_id'      => $node['id'],
				'author_id'    => $user_id,
				'content_html' => $html,
				'created_at'   => $now,
				'updated_at'   => $now,
			)
		);
		if ( ! $ok ) {
			return Rest\Base::db_error();
		}
		$id = (int) $wpdb->insert_id;
		Comment_Mail::notify( $id, $node, $user_id );
		return self::shaped( $id, $user_id );
	}

	/**
	 * Правка своего комментария, пока его не прочитали.
	 *
	 * @param int    $id      Комментарий.
	 * @param string $html    HTML от клиента.
	 * @param int    $user_id Пользователь.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function update( int $id, string $html, int $user_id ) {
		$row = self::open_own( $id, $user_id, true );
		if ( is_wp_error( $row ) ) {
			return $row;
		}
		$html = self::clean( $html );
		if ( is_wp_error( $html ) ) {
			return $html;
		}
		global $wpdb;
		if ( false === $wpdb->update(
			Schema::table( 'comments' ),
			array(
				'content_html' => $html,
				'updated_at'   => Schema::now(),
			),
			array( 'id' => $id ),
			array( '%s', '%s' ),
			array( '%d' )
		) ) {
			return Rest\Base::db_error();
		}
		return self::shaped( $id, $user_id );
	}

	/**
	 * Удаление. Автор удаляет своё, пока не прочитано; владелица — любое (№ 295).
	 *
	 * @param int $id      Комментарий.
	 * @param int $user_id Пользователь.
	 * @return array{deleted:bool,id:int}|\WP_Error
	 */
	public static function delete( int $id, int $user_id ) {
		$row = self::row( $id );
		if ( $row && office_can_manage( $user_id ) ) {
			$node = Nodes::row( $row['node_id'] );
			if ( $node && Nodes::is_hidden( $node ) ) {
				return Db::conflict( 'office_archived', 'Это в архиве. Сначала верни.' );
			}
			$gate = self::gate( (int) $row['project_id'], $user_id, true );
			if ( is_wp_error( $gate ) ) {
				return $gate;
			}
		} else {
			$row = self::open_own( $id, $user_id, true );
			if ( is_wp_error( $row ) ) {
				return $row;
			}
		}
		global $wpdb;
		if ( false === $wpdb->delete( Schema::table( 'comments' ), array( 'id' => $id ), array( '%d' ) ) ) {
			return Rest\Base::db_error();
		}
		return array(
			'deleted' => true,
			'id'      => $id,
		);
	}

	/**
	 * Отмечает комментарии узла прочитанными до $last_id включительно.
	 *
	 * @param int $node_id Узел.
	 * @param int $user_id Читающий.
	 * @param int $last_id Последний увиденный комментарий.
	 * @return array{last_read:int,unread:int}|\WP_Error
	 */
	public static function mark_read( int $node_id, int $user_id, int $last_id ) {
		$node = self::target( $node_id, $user_id );
		if ( is_wp_error( $node ) ) {
			return $node;
		}
		global $wpdb;
		$table = Schema::table( 'comments' );
		$reads = Schema::table( 'comment_reads' );
		$top   = (int) $wpdb->get_var( $wpdb->prepare( "SELECT COALESCE(MAX(id), 0) FROM $table WHERE node_id = %d", $node_id ) );
		$last  = max( 0, min( $last_id, $top ) );
		$wpdb->query( $wpdb->prepare( "INSERT INTO $reads (user_id, node_id, last_read_id) VALUES (%d, %d, %d) ON DUPLICATE KEY UPDATE last_read_id = GREATEST(last_read_id, VALUES(last_read_id))", $user_id, $node_id, $last ) );
		$list = self::for_node( $node_id, $user_id );
		return array(
			'last_read' => $list['last_read'],
			'unread'    => $list['unread'],
		);
	}

	/**
	 * Счётчики по узлам проекта для читающего: node_id => [всего, непрочитанных].
	 *
	 * @param int $project_id Проект.
	 * @param int $user_id    Читающий.
	 * @return array<int,array{0:int,1:int}>
	 */
	public static function counts( int $project_id, int $user_id ): array {
		if ( ! Projects::tab_on( $project_id, 'talk' ) ) {
			return array();
		}
		global $wpdb;
		$table = Schema::table( 'comments' );
		$reads = Schema::table( 'comment_reads' );
		$rows  = $wpdb->get_results(
			$wpdb->prepare(
				"SELECT c.node_id, COUNT(*) AS total, SUM(c.author_id <> %d AND c.id > COALESCE(r.last_read_id, 0)) AS unread
				FROM $table c LEFT JOIN $reads r ON r.node_id = c.node_id AND r.user_id = %d
				WHERE c.project_id = %d GROUP BY c.node_id",
				$user_id,
				$user_id,
				$project_id
			),
			ARRAY_A
		);
		$out   = array();
		foreach ( $rows ? $rows : array() as $row ) {
			$out[ (int) $row['node_id'] ] = array( (int) $row['total'], (int) $row['unread'] );
		}
		return $out;
	}

	/**
	 * Непрочитанное по проектам, которые пользователь читает: project_id => число. Архивное и скрытое от клиента не считается.
	 *
	 * @param int $user_id Пользователь.
	 * @return array<int,int>
	 */
	public static function unread_by_project( int $user_id ): array {
		global $wpdb;
		$table    = Schema::table( 'comments' );
		$reads    = Schema::table( 'comment_reads' );
		$projects = office_readable_project_ids( $user_id );
		$where    = '';
		if ( null !== $projects ) {
			if ( ! $projects ) {
				return array();
			}
			$where = ' AND c.project_id IN (' . Db::ids( $projects ) . ')';
		}
		$nodes = Schema::table( 'nodes' );
		$rows  = $wpdb->get_results(
			$wpdb->prepare(
				"SELECT c.project_id, c.node_id, COUNT(*) AS n FROM $table c JOIN $nodes pr ON pr.id = c.project_id AND pr.show_talk = 1 LEFT JOIN $reads r ON r.node_id = c.node_id AND r.user_id = %d
				WHERE c.author_id <> %d AND c.id > COALESCE(r.last_read_id, 0)$where GROUP BY c.project_id, c.node_id",
				$user_id,
				$user_id
			),
			ARRAY_A
		);
		if ( ! $rows ) {
			return array();
		}
		$skip = Search::hidden_ids();
		if ( null !== $projects ) {
			$skip += Nodes::client_closed_ids( $projects );
		}
		$out = array();
		foreach ( $rows as $row ) {
			if ( isset( $skip[ (int) $row['node_id'] ] ) ) {
				continue;
			}
			$out[ (int) $row['project_id'] ] = ( $out[ (int) $row['project_id'] ] ?? 0 ) + (int) $row['n'];
		}
		return $out;
	}

	/**
	 * Удаляет комментарии узлов вместе с отметками прочитанного. Транзакцию ведёт вызывающий.
	 *
	 * @param string $ids_sql Список id узлов (Db::ids()).
	 */
	public static function delete_for_nodes( string $ids_sql ): void {
		global $wpdb;
		foreach ( array( 'comments', 'comment_reads', 'comment_notices' ) as $name ) {
			Db::ok( $wpdb->query( 'DELETE FROM ' . Schema::table( $name ) . " WHERE node_id IN ($ids_sql)" ) );
		}
	}

	/**
	 * Последний прочитанный пользователем комментарий узла.
	 *
	 * @param int $node_id Узел.
	 * @param int $user_id Пользователь.
	 */
	public static function last_read( int $node_id, int $user_id ): int {
		global $wpdb;
		$reads = Schema::table( 'comment_reads' );
		return (int) $wpdb->get_var( $wpdb->prepare( "SELECT last_read_id FROM $reads WHERE node_id = %d AND user_id = %d", $node_id, $user_id ) );
	}

	/**
	 * Дальше всех прочитанное каждой стороной: владелицей (manage) и клиентами (client).
	 *
	 * @param int $node_id Узел.
	 * @return array{manage:int,client:int}
	 */
	private static function seen_by_side( int $node_id ): array {
		global $wpdb;
		$reads = Schema::table( 'comment_reads' );
		$rows  = $wpdb->get_results( $wpdb->prepare( "SELECT user_id, last_read_id FROM $reads WHERE node_id = %d", $node_id ), ARRAY_A );
		$out   = array(
			'manage' => 0,
			'client' => 0,
		);
		foreach ( $rows ? $rows : array() as $row ) {
			$side         = user_can( (int) $row['user_id'], 'office_manage' ) ? 'manage' : 'client';
			$out[ $side ] = max( $out[ $side ], (int) $row['last_read_id'] );
		}
		return $out;
	}

	/**
	 * Свой комментарий, который ещё можно менять: не прочитан другой стороной, узел читаем и не в архиве.
	 *
	 * @param int  $id      Комментарий.
	 * @param int  $user_id Пользователь.
	 * @param bool $write   Узел должен быть открыт для записи.
	 * @return array<string,mixed>|\WP_Error
	 */
	private static function open_own( int $id, int $user_id, bool $write ) {
		$row = self::row( $id );
		if ( ! $row ) {
			return Rest\Base::not_found( 'Комментарий не найден. Обнови страницу.' );
		}
		$node = self::target( $row['node_id'], $user_id, $write );
		if ( is_wp_error( $node ) ) {
			// Чужая и скрытая задача отвечает так же, как несуществующий комментарий: по номеру не узнать, есть ли он у других.
			return 404 === ( $node->get_error_data()['status'] ?? 0 ) ? Rest\Base::not_found( 'Комментарий не найден. Обнови страницу.' ) : $node;
		}
		if ( $row['author_id'] !== $user_id ) {
			return Rest\Base::forbidden();
		}
		$author_is_client = ! office_can_manage( $user_id );
		$seen             = self::seen_by_side( $row['node_id'] );
		if ( $seen[ $author_is_client ? 'manage' : 'client' ] >= $id ) {
			return Db::conflict( 'office_comment_read', 'Комментарий уже прочитали: его нельзя менять.' );
		}
		return $row;
	}

	/**
	 * Очистка и проверка текста: белый список HTML, без картинок, не пусто, не больше потолка.
	 *
	 * @param string $html От клиента.
	 * @return string|\WP_Error
	 */
	private static function clean( string $html ) {
		// До очистки: очистка медленная на огромных входах, а честный редактор присылает почти столько же, сколько хранит.
		if ( Text::length( $html ) > self::MAX * 2 ) {
			return Db::bad( 'office_too_long', 'Комментарий слишком длинный.' );
		}
		// Профиль комментария: без картинок, таблиц, блоков и линий (файл принадлежит заметке, а не переписке).
		$html = Sanitizer::clean( $html, true );
		if ( Sanitizer::is_blank( $html ) ) {
			return Db::bad( 'office_empty', 'Комментарий пустой.' );
		}
		if ( Text::length( $html ) > self::MAX ) {
			return Db::bad( 'office_too_long', 'Комментарий слишком длинный.' );
		}
		return $html;
	}

	/**
	 * Предохранитель частоты: считает комментарии пользователя за окно в transient.
	 *
	 * @param int $user_id Автор.
	 */
	private static function rate_ok( int $user_id ): bool {
		$key   = 'office_cmt_rate_' . $user_id;
		$state = get_transient( $key );
		$now   = time();
		if ( ! is_array( $state ) || $now - (int) ( $state['since'] ?? 0 ) >= self::RATE_WINDOW ) {
			$state = array(
				'since' => $now,
				'n'     => 0,
			);
		}
		if ( $state['n'] >= self::RATE_MAX ) {
			return false;
		}
		++$state['n'];
		set_transient( $key, $state, self::RATE_WINDOW );
		return true;
	}

	/**
	 * Комментарий в формате for_node() для читающего.
	 *
	 * @param int $id      Комментарий.
	 * @param int $user_id Читающий.
	 * @return array<string,mixed>|\WP_Error
	 */
	private static function shaped( int $id, int $user_id ) {
		$row = self::row( $id );
		if ( ! $row ) {
			return Rest\Base::db_error();
		}
		foreach ( self::for_node( $row['node_id'], $user_id )['items'] as $item ) {
			if ( $item['id'] === $id ) {
				return $item;
			}
		}
		return Rest\Base::db_error();
	}

	/**
	 * Типы полей строки.
	 *
	 * @param array<string,mixed> $row Строка из базы.
	 * @return array<string,mixed>
	 */
	private static function cast( array $row ): array {
		foreach ( array( 'id', 'project_id', 'node_id', 'author_id' ) as $key ) {
			$row[ $key ] = (int) $row[ $key ];
		}
		return $row;
	}
}
