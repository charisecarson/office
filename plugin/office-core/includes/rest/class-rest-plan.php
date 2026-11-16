<?php
/**
 * REST: живой план дел.
 *
 * @package Office\Core
 */

namespace Office\Core\Rest;

use Office\Core\Plan as Store;

defined( 'ABSPATH' ) || exit;

/**
 * GET/POST /plan, PATCH/DELETE /plan/{id}, POST /plan/clear-done, POST /plan/reorder, POST /plan/{id}/steps, POST /plan/{id}/steps/reorder, PATCH/DELETE /plan-steps/{id}. Всё только для office_manage.
 */
final class Plan extends Base {

	/**
	 * Регистрирует маршруты.
	 */
	public function register(): void {
		register_rest_route(
			self::NS,
			'/plan',
			array(
				array(
					'methods'             => \WP_REST_Server::READABLE,
					'callback'            => array( $this, 'index' ),
					'permission_callback' => array( $this, 'can_manage' ),
				),
				array(
					'methods'             => \WP_REST_Server::CREATABLE,
					'callback'            => array( $this, 'create' ),
					'permission_callback' => array( $this, 'can_manage' ),
					'args'                => array(
						'items' => array(
							'type'     => 'array',
							'required' => true,
							'minItems' => 1,
							'maxItems' => Store::BATCH_MAX,
						),
					),
				),
			)
		);

		register_rest_route(
			self::NS,
			'/plan/clear-done',
			array(
				'methods'             => \WP_REST_Server::CREATABLE,
				'callback'            => array( $this, 'clear_done' ),
				'permission_callback' => array( $this, 'can_manage' ),
			)
		);

		register_rest_route(
			self::NS,
			'/plan/reorder',
			array(
				'methods'             => \WP_REST_Server::CREATABLE,
				'callback'            => array( $this, 'reorder' ),
				'permission_callback' => array( $this, 'can_manage' ),
				'args'                => array(
					'ids'  => array(
						'type'     => 'array',
						'required' => true,
						'minItems' => 1,
						'maxItems' => Store::MAX_ITEMS,
						'items'    => array(
							'type'    => 'integer',
							'minimum' => 1,
						),
					),
					'move' => array(
						'type'                 => 'object',
						'required'             => false,
						'additionalProperties' => false,
						'properties'           => array(
							'id'     => array(
								'type'    => 'integer',
								'minimum' => 1,
							),
							'sector' => array(
								'type' => 'string',
								'enum' => Store::SECTORS,
							),
						),
					),
				),
			)
		);

		register_rest_route(
			self::NS,
			'/plan/(?P<id>\d+)',
			array(
				'args' => array( 'id' => self::id_arg() ),
				array(
					'methods'             => 'PATCH',
					'callback'            => array( $this, 'mark' ),
					'permission_callback' => array( $this, 'can_manage' ),
					'args'                => array(
						'done'         => array( 'type' => 'boolean' ),
						'title'        => array( 'type' => 'string' ),
						'due_on'       => array( 'type' => array( 'string', 'null' ) ),
						'estimate_min' => array( 'type' => array( 'integer', 'null' ) ),
						'category_id'  => array( 'type' => array( 'integer', 'null' ) ),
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
			'/plan/(?P<id>\d+)/steps',
			array(
				'methods'             => \WP_REST_Server::CREATABLE,
				'callback'            => array( $this, 'create_step' ),
				'permission_callback' => array( $this, 'can_manage' ),
				'args'                => array(
					'id'   => self::id_arg(),
					'text' => array(
						'type'     => 'string',
						'required' => true,
					),
				),
			)
		);

		register_rest_route(
			self::NS,
			'/plan/(?P<id>\d+)/steps/reorder',
			array(
				'methods'             => \WP_REST_Server::CREATABLE,
				'callback'            => array( $this, 'reorder_steps' ),
				'permission_callback' => array( $this, 'can_manage' ),
				'args'                => array(
					'id'  => self::id_arg(),
					'ids' => array(
						'type'     => 'array',
						'required' => true,
						'minItems' => 1,
						'maxItems' => Store::STEPS_MAX,
						'items'    => array(
							'type'    => 'integer',
							'minimum' => 1,
						),
					),
				),
			)
		);

		register_rest_route(
			self::NS,
			'/plan-steps/(?P<id>\d+)',
			array(
				'args' => array( 'id' => self::id_arg() ),
				array(
					'methods'             => 'PATCH',
					'callback'            => array( $this, 'mark_step' ),
					'permission_callback' => array( $this, 'can_manage' ),
					'args'                => array(
						'done' => array( 'type' => 'boolean' ),
						'text' => array( 'type' => 'string' ),
					),
				),
				array(
					'methods'             => \WP_REST_Server::DELETABLE,
					'callback'            => array( $this, 'delete_step' ),
					'permission_callback' => array( $this, 'can_manage' ),
				),
			)
		);
	}

	/**
	 * План текущего пользователя.
	 *
	 * @return \WP_REST_Response
	 */
	public function index() {
		return rest_ensure_response( array( 'items' => Store::for_user( get_current_user_id() ) ) );
	}

	/**
	 * Добавление дел в конец плана.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function create( \WP_REST_Request $request ) {
		$result = Store::add( get_current_user_id(), $request['items'] );
		if ( is_wp_error( $result ) ) {
			return $result;
		}
		$response = rest_ensure_response( array( 'items' => $result ) );
		$response->set_status( 201 );
		return $response;
	}

	/**
	 * Правка дела: отметка, название, срок, оценка, категория.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function mark( \WP_REST_Request $request ) {
		$fields = array();
		if ( null !== $request->get_param( 'done' ) ) {
			$fields['done'] = (bool) $request['done'];
		}
		if ( null !== $request->get_param( 'title' ) ) {
			$fields['title'] = $request['title'];
		}
		foreach ( array( 'due_on', 'estimate_min', 'category_id' ) as $key ) {
			if ( $request->has_param( $key ) ) {
				$fields[ $key ] = $request->get_param( $key );
			}
		}
		$result = Store::update( get_current_user_id(), (int) $request['id'], $fields );
		return is_wp_error( $result ) ? $result : rest_ensure_response( $result );
	}

	/**
	 * Порядок дел одного списка, с переносом одного дела между списками (`move`).
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function reorder( \WP_REST_Request $request ) {
		$move   = $request['move'];
		$result = Store::reorder( get_current_user_id(), (array) $request['ids'], is_array( $move ) ? $move : null );
		return is_wp_error( $result ) ? $result : rest_ensure_response( $result );
	}

	/**
	 * Новый шаг в конец дела.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function create_step( \WP_REST_Request $request ) {
		$result = Store::add_step( get_current_user_id(), (int) $request['id'], $request['text'] );
		if ( is_wp_error( $result ) ) {
			return $result;
		}
		$response = rest_ensure_response( $result );
		$response->set_status( 201 );
		return $response;
	}

	/**
	 * Порядок шагов дела.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function reorder_steps( \WP_REST_Request $request ) {
		$result = Store::reorder_steps( get_current_user_id(), (int) $request['id'], (array) $request['ids'] );
		return is_wp_error( $result ) ? $result : rest_ensure_response( $result );
	}

	/**
	 * Правка шага: отметка и/или текст.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function mark_step( \WP_REST_Request $request ) {
		$fields = array();
		if ( null !== $request->get_param( 'done' ) ) {
			$fields['done'] = (bool) $request['done'];
		}
		if ( null !== $request->get_param( 'text' ) ) {
			$fields['text'] = $request['text'];
		}
		$result = Store::update_step( get_current_user_id(), (int) $request['id'], $fields );
		return is_wp_error( $result ) ? $result : rest_ensure_response( $result );
	}

	/**
	 * Удаление шага.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function delete_step( \WP_REST_Request $request ) {
		$result = Store::delete_step( get_current_user_id(), (int) $request['id'] );
		return is_wp_error( $result ) ? $result : rest_ensure_response( $result );
	}

	/**
	 * Удаление дела.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function delete( \WP_REST_Request $request ) {
		$result = Store::delete( get_current_user_id(), (int) $request['id'] );
		return is_wp_error( $result ) ? $result : rest_ensure_response( $result );
	}

	/**
	 * Убрать выполненные.
	 *
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function clear_done() {
		$result = Store::clear_done( get_current_user_id() );
		return is_wp_error( $result ) ? $result : rest_ensure_response( $result );
	}
}
