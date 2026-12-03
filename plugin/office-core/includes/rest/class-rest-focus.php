<?php
/**
 * REST: фокус-сессии над задачей.
 *
 * @package Office\Core
 */

namespace Office\Core\Rest;

use Office\Core\Focus as Store;

defined( 'ABSPATH' ) || exit;

/**
 * POST /focus-sessions, DELETE /focus-sessions/{id}, GET /nodes/{id}/focus-sessions. Всё только для office_manage:
 * клиентам фокус-сессии закрыты (DECISIONS № 439, 441).
 */
final class Focus extends Base {

	/**
	 * Регистрирует маршруты.
	 */
	public function register(): void {
		register_rest_route(
			self::NS,
			'/focus-sessions',
			array(
				'methods'             => \WP_REST_Server::CREATABLE,
				'callback'            => array( $this, 'create' ),
				'permission_callback' => array( $this, 'can_manage' ),
				'args'                => array(
					'node_id' => self::id_arg(),
					'minutes' => array(
						'type'     => 'integer',
						'required' => true,
						'minimum'  => 1,
						'maximum'  => Store::MINUTES_MAX,
					),
					'started' => array(
						'type'     => 'integer',
						'required' => true,
						'minimum'  => 1,
					),
				),
			)
		);

		register_rest_route(
			self::NS,
			'/focus-sessions/(?P<id>\d+)',
			array(
				'methods'             => \WP_REST_Server::DELETABLE,
				'callback'            => array( $this, 'delete' ),
				'permission_callback' => array( $this, 'can_manage' ),
				'args'                => array( 'id' => self::id_arg() ),
			)
		);

		register_rest_route(
			self::NS,
			'/nodes/(?P<id>\d+)/focus-sessions',
			array(
				'methods'             => \WP_REST_Server::READABLE,
				'callback'            => array( $this, 'for_node' ),
				'permission_callback' => array( $this, 'can_manage' ),
				'args'                => array( 'id' => self::id_arg() ),
			)
		);
	}

	/**
	 * Запись сессии: 201 — новая, 200 — такая уже записана.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function create( \WP_REST_Request $request ) {
		$result = Store::record( get_current_user_id(), (int) $request['node_id'], $request['minutes'], $request['started'] );
		if ( is_wp_error( $result ) ) {
			return $result;
		}
		$response = rest_ensure_response( $result );
		$response->set_status( $result['created'] ? 201 : 200 );
		return $response;
	}

	/**
	 * Удаление ошибочной записи.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function delete( \WP_REST_Request $request ) {
		$result = Store::delete( get_current_user_id(), (int) $request['id'] );
		return is_wp_error( $result ) ? $result : rest_ensure_response( $result );
	}

	/**
	 * «План и факт» задачи.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function for_node( \WP_REST_Request $request ) {
		$node = self::readable_node( (int) $request['id'] );
		if ( is_wp_error( $node ) ) {
			return $node;
		}
		if ( $node['depth'] < 2 ) {
			return new \WP_Error( 'office_bad_focus', 'Фокус-сессии есть у задач и подзадач.', array( 'status' => 400 ) );
		}
		return rest_ensure_response( Store::for_node( get_current_user_id(), $node['id'] ) );
	}
}
