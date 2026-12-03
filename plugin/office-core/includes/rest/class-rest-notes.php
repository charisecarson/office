<?php
/**
 * REST: заметки.
 *
 * @package Office\Core
 */

namespace Office\Core\Rest;

use Office\Core\Db;
use Office\Core\Notes as Store;
use Office\Core\Sanitizer;
use Office\Core\Text;
use Office\Core\Wall;

defined( 'ABSPATH' ) || exit;

/**
 * GET /nodes/{id}/notes, GET/PATCH/DELETE /notes/{id}, POST /notes, GET /notes/{id}/revisions.
 * Карточки сводной и справочника создаются тем же маршрутом (scope), список и порядок — в Rest\Wall.
 */
final class Notes extends Base {

	/**
	 * Регистрирует маршруты.
	 */
	public function register(): void {
		$body = array(
			'type'      => 'string',
			'maxLength' => Sanitizer::MAX,
		);
		$type = array(
			'type'              => 'string',
			'validate_callback' => static fn( $value ) => in_array( $value, \Office\Core\Card_Tags::slugs(), true ),
		);
		$head = array(
			'type'              => array( 'string', 'null' ),
			'maxLength'         => Store::TITLE_MAX * 2,
			'sanitize_callback' => static fn( $value ) => Text::line( $value ),
			'validate_callback' => 'rest_validate_request_arg',
		);

		register_rest_route(
			self::NS,
			'/nodes/(?P<id>\d+)/notes',
			array(
				'methods'             => \WP_REST_Server::READABLE,
				'callback'            => array( $this, 'index' ),
				'permission_callback' => array( $this, 'can_read' ),
				'args'                => array( 'id' => self::id_arg() ),
			)
		);

		register_rest_route(
			self::NS,
			'/notes',
			array(
				'methods'             => \WP_REST_Server::CREATABLE,
				'callback'            => array( $this, 'create' ),
				'permission_callback' => array( $this, 'can_manage' ),
				'args'                => array(
					'scope'        => array(
						'type'    => 'string',
						'enum'    => Store::SCOPES,
						'default' => 'task',
					),
					'node_id'      => array(
						'type'    => 'integer',
						'minimum' => 1,
					),
					'title'        => $head,
					'card_type'    => $type,
					'section_id'   => array(
						'type'    => 'integer',
						'minimum' => 0,
					),
					'content_html' => $body + array( 'default' => '' ),
					'content_md'   => $body + array( 'default' => '' ),
				),
			)
		);

		register_rest_route(
			self::NS,
			'/notes/(?P<id>\d+)',
			array(
				'args' => array( 'id' => self::id_arg() ),
				array(
					'methods'             => \WP_REST_Server::READABLE,
					'callback'            => array( $this, 'show' ),
					'permission_callback' => array( $this, 'can_read' ),
				),
				array(
					'methods'             => 'PATCH',
					'callback'            => array( $this, 'update' ),
					'permission_callback' => array( $this, 'can_manage' ),
					'args'                => array(
						'updated_at'     => array(
							'type'   => 'string',
							'format' => 'date-time',
						),
						'title'          => $head,
						'card_type'      => $type,
						'section_id'     => array(
							'type'    => 'integer',
							'minimum' => 0,
						),
						'content_html'   => $body,
						'content_md'     => $body,
						'is_pinned'      => array( 'type' => 'boolean' ),
						'client_visible' => array( 'type' => 'boolean' ),
					),
				),
				array(
					'methods'             => \WP_REST_Server::DELETABLE,
					'callback'            => array( $this, 'delete' ),
					'permission_callback' => array( $this, 'can_manage' ),
				),
			)
		);

		register_rest_route(
			self::NS,
			'/projects/(?P<id>\d+)/notes/reorder',
			array(
				'methods'             => \WP_REST_Server::CREATABLE,
				'callback'            => array( $this, 'reorder' ),
				'permission_callback' => array( $this, 'can_manage' ),
				'args'                => array(
					'id'  => self::id_arg(),
					'ids' => array(
						'type'              => 'array',
						'required'          => true,
						'maxItems'          => 500,
						'items'             => array(
							'type'    => 'integer',
							'minimum' => 1,
						),
						'validate_callback' => 'rest_validate_request_arg',
						'sanitize_callback' => 'rest_sanitize_request_arg',
					),
				),
			)
		);

		register_rest_route(
			self::NS,
			'/nodes/(?P<id>\d+)/notes/reorder',
			array(
				'methods'             => \WP_REST_Server::CREATABLE,
				'callback'            => array( $this, 'reorder_node' ),
				'permission_callback' => array( $this, 'can_manage' ),
				'args'                => array(
					'id'  => self::id_arg(),
					'ids' => array(
						'type'              => 'array',
						'required'          => true,
						'maxItems'          => 500,
						'items'             => array(
							'type'    => 'integer',
							'minimum' => 1,
						),
						'validate_callback' => 'rest_validate_request_arg',
						'sanitize_callback' => 'rest_sanitize_request_arg',
					),
				),
			)
		);

		register_rest_route(
			self::NS,
			'/notes/(?P<id>\d+)/revisions',
			array(
				'methods'             => \WP_REST_Server::READABLE,
				'callback'            => array( $this, 'revisions' ),
				'permission_callback' => array( $this, 'can_manage' ),
				'args'                => array( 'id' => self::id_arg() ),
			)
		);
	}

	/**
	 * Заметки узла.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function index( \WP_REST_Request $request ) {
		$node = self::readable_node( (int) $request['id'] );
		if ( is_wp_error( $node ) ) {
			return $node;
		}
		return rest_ensure_response( Store::visible_to( Store::for_node( $node['id'] ), get_current_user_id() ) );
	}

	/**
	 * Одна заметка.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function show( \WP_REST_Request $request ) {
		$note = self::readable_note( (int) $request['id'] );
		return is_wp_error( $note ) ? $note : rest_ensure_response( Store::shape( $note ) );
	}

	/**
	 * Порядок заметок проекта: только владелица, список ровно из заметок проекта.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function reorder( \WP_REST_Request $request ) {
		$result = Store::reorder_root( (int) $request['id'], array_map( 'intval', (array) $request['ids'] ) );
		return is_wp_error( $result ) ? $result : rest_ensure_response( $result );
	}

	/**
	 * Порядок постов проекта, задачи или подзадачи: только владелица, список ровно из постов узла.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function reorder_node( \WP_REST_Request $request ) {
		$result = Store::reorder_node( (int) $request['id'], array_map( 'intval', (array) $request['ids'] ) );
		return is_wp_error( $result ) ? $result : rest_ensure_response( $result );
	}

	/**
	 * Версии заметки.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function revisions( \WP_REST_Request $request ) {
		$note = self::readable_note( (int) $request['id'] );
		return is_wp_error( $note ) ? $note : rest_ensure_response( Store::revisions( $note['id'] ) );
	}

	/**
	 * Новая заметка задачи или проекта, карточка сводной или справочника.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function create( \WP_REST_Request $request ) {
		$title = self::title( $request );
		if ( is_wp_error( $title ) ) {
			return $title;
		}
		$scope   = (string) $request['scope'];
		$node_id = (int) $request['node_id'];
		$user    = get_current_user_id();
		$html    = (string) $request['content_html'];
		$md      = (string) $request['content_md'];

		if ( 'reference' !== $scope && $node_id < 1 ) {
			return Db::bad( 'office_bad_target', 'Не указано место поста (node_id).' );
		}
		if ( 'task' === $scope ) {
			if ( null !== $request->get_param( 'card_type' ) ) {
				return Db::bad( 'office_not_card', 'Тип есть только у карточек информации и справочника.' );
			}
			$note = Store::create( $node_id, $title, $html, $md, $user );
		} else {
			if ( null === $title ) {
				return Db::bad( 'office_title_required', 'У карточки должен быть заголовок.' );
			}
			$type = null === $request->get_param( 'card_type' ) ? 'data' : (string) $request['card_type'];
			$note = Wall::create( $scope, 'wall' === $scope ? $node_id : null, $title, $type, $html, $md, $user, (int) $request['section_id'] );
		}
		if ( is_wp_error( $note ) ) {
			return $note;
		}
		$response = rest_ensure_response( $note );
		$response->set_status( 201 );
		return $response;
	}

	/**
	 * Правка текста, заголовка или закрепа.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function update( \WP_REST_Request $request ) {
		$fields = array();
		if ( $request->has_param( 'title' ) ) {
			$title = self::title( $request );
			if ( is_wp_error( $title ) ) {
				return $title;
			}
			$fields['title'] = $title;
		}
		foreach ( array( 'content_html', 'content_md', 'card_type' ) as $key ) {
			if ( null !== $request->get_param( $key ) ) {
				$fields[ $key ] = (string) $request->get_param( $key );
			}
		}
		if ( null !== $request->get_param( 'is_pinned' ) ) {
			$fields['is_pinned'] = (bool) $request->get_param( 'is_pinned' );
		}
		if ( null !== $request->get_param( 'client_visible' ) ) {
			$fields['client_visible'] = (bool) $request->get_param( 'client_visible' );
		}
		if ( null !== $request->get_param( 'section_id' ) ) {
			$fields['section_id'] = (int) $request->get_param( 'section_id' );
		}
		if ( ! $fields ) {
			return Db::bad( 'office_nothing', 'Нечего сохранять.' );
		}
		$expected = $request->has_param( 'updated_at' ) ? Db::from_iso( $request['updated_at'] ) : null;
		return self::respond( Store::update( (int) $request['id'], $fields, $expected ) );
	}

	/**
	 * Удаление заметки.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function delete( \WP_REST_Request $request ) {
		return self::respond( Store::delete( (int) $request['id'] ) );
	}

	/**
	 * Заголовок: пустой — null; длина проверяется после нормализации.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return string|null|\WP_Error
	 */
	private static function title( \WP_REST_Request $request ) {
		$title = $request->get_param( 'title' );
		if ( null === $title || '' === $title ) {
			return null;
		}
		$title = Text::line( $title );
		return Text::length( $title ) > Store::TITLE_MAX
			? Db::bad( 'office_too_long', sprintf( 'Заголовок: не длиннее %d символов.', Store::TITLE_MAX ) )
			: ( '' === $title ? null : $title );
	}

	/**
	 * Ответ или ошибка.
	 *
	 * @param mixed $result Результат хранилища.
	 * @return \WP_REST_Response|\WP_Error
	 */
	private static function respond( $result ) {
		return is_wp_error( $result ) ? $result : rest_ensure_response( $result );
	}
}
