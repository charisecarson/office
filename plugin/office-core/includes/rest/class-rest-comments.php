<?php
/**
 * REST: комментарии под задачей. Читают и пишут владелица и клиенты проекта (№ 292–295).
 *
 * @package Office\Core
 */

namespace Office\Core\Rest;

use Office\Core\Comments as Store;

defined( 'ABSPATH' ) || exit;

/**
 * Единственное место, где клиент что-то пишет: права на каждую запись проверяет Comments (читаемость узла, архив, автор).
 */
final class Comments extends Base {

	/**
	 * Регистрирует маршруты.
	 */
	public function register(): void {
		$html = array(
			'type'      => 'string',
			'required'  => true,
			'maxLength' => Store::MAX * 2,
		);

		register_rest_route(
			self::NS,
			'/nodes/(?P<id>\d+)/comments',
			array(
				array(
					'methods'             => \WP_REST_Server::READABLE,
					'callback'            => array( $this, 'index' ),
					'permission_callback' => array( $this, 'can_read' ),
					'args'                => array( 'id' => self::id_arg() ),
				),
				array(
					'methods'             => \WP_REST_Server::CREATABLE,
					'callback'            => array( $this, 'create' ),
					'permission_callback' => array( $this, 'can_read' ),
					'args'                => array(
						'id'           => self::id_arg(),
						'content_html' => $html,
					),
				),
			)
		);

		register_rest_route(
			self::NS,
			'/nodes/(?P<id>\d+)/comments/read',
			array(
				'methods'             => \WP_REST_Server::CREATABLE,
				'callback'            => array( $this, 'read' ),
				'permission_callback' => array( $this, 'can_read' ),
				'args'                => array(
					'id'      => self::id_arg(),
					'last_id' => array(
						'type'     => 'integer',
						'minimum'  => 1,
						'required' => true,
					),
				),
			)
		);

		register_rest_route(
			self::NS,
			'/comments/(?P<id>\d+)',
			array(
				'args' => array( 'id' => self::id_arg() ),
				array(
					'methods'             => 'PATCH',
					'callback'            => array( $this, 'update' ),
					'permission_callback' => array( $this, 'can_read' ),
					'args'                => array( 'content_html' => $html ),
				),
				array(
					'methods'             => \WP_REST_Server::DELETABLE,
					'callback'            => array( $this, 'delete' ),
					'permission_callback' => array( $this, 'can_read' ),
				),
			)
		);
	}

	/**
	 * Комментарии задачи.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function index( \WP_REST_Request $request ) {
		$user = get_current_user_id();
		$node = Store::target( (int) $request['id'], $user );
		if ( is_wp_error( $node ) ) {
			return $node;
		}
		return rest_ensure_response( Store::for_node( $node['id'], $user ) );
	}

	/**
	 * Новый комментарий.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function create( \WP_REST_Request $request ) {
		$item = Store::create( (int) $request['id'], (string) $request['content_html'], get_current_user_id() );
		if ( is_wp_error( $item ) ) {
			return $item;
		}
		$response = rest_ensure_response( $item );
		$response->set_status( 201 );
		return $response;
	}

	/**
	 * Отметка «прочитано».
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function read( \WP_REST_Request $request ) {
		$done = Store::mark_read( (int) $request['id'], get_current_user_id(), (int) $request['last_id'] );
		return is_wp_error( $done ) ? $done : rest_ensure_response( $done );
	}

	/**
	 * Правка своего комментария.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function update( \WP_REST_Request $request ) {
		$item = Store::update( (int) $request['id'], (string) $request['content_html'], get_current_user_id() );
		return is_wp_error( $item ) ? $item : rest_ensure_response( $item );
	}

	/**
	 * Удаление.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function delete( \WP_REST_Request $request ) {
		$done = Store::delete( (int) $request['id'], get_current_user_id() );
		return is_wp_error( $done ) ? $done : rest_ensure_response( $done );
	}
}
