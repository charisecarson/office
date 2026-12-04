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
 * GET/POST /plan, GET/POST /plan/sort (мастер, шаг 10.6), POST /plan/layout и /plan/layout/apply (раскладка), PATCH/DELETE /plan/{id}, POST /plan/clear-done, POST /plan/reorder. Всё только для office_manage.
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
			'/plan/sort/cleared',
			array(
				array(
					'methods'             => \WP_REST_Server::EDITABLE,
					'callback'            => array( $this, 'sort_cleared' ),
					'permission_callback' => array( $this, 'can_manage' ),
					'args'                => array(
						'cleared' => array(
							'type'     => 'boolean',
							'required' => true,
						),
					),
				),
			)
		);
		register_rest_route(
			self::NS,
			'/plan/layout',
			array(
				array(
					'methods'             => \WP_REST_Server::CREATABLE,
					'callback'            => array( $this, 'layout' ),
					'permission_callback' => array( $this, 'can_manage' ),
					'args'                => array(
						'start' => array(
							'type'     => 'string',
							'required' => false,
						),
					),
				),
			)
		);
		register_rest_route(
			self::NS,
			'/plan/layout/apply',
			array(
				array(
					'methods'             => \WP_REST_Server::CREATABLE,
					'callback'            => array( $this, 'layout_apply' ),
					'permission_callback' => array( $this, 'can_manage' ),
					'args'                => array(
						'blocks' => array(
							'type'     => 'array',
							'required' => true,
							'minItems' => 1,
							'maxItems' => \Office\Core\Plan_Layout::APPLY_MAX,
						),
					),
				),
			)
		);
		register_rest_route(
			self::NS,
			'/plan/sort',
			array(
				array(
					'methods'             => \WP_REST_Server::READABLE,
					'callback'            => array( $this, 'sort_state' ),
					'permission_callback' => array( $this, 'can_manage' ),
				),
				array(
					'methods'             => \WP_REST_Server::CREATABLE,
					'callback'            => array( $this, 'sort_save' ),
					'permission_callback' => array( $this, 'can_manage' ),
					'args'                => array(
						'rows'   => array(
							'type'     => 'array',
							'required' => true,
							'minItems' => 1,
							'maxItems' => \Office\Core\Plan_Sort::ROWS_MAX,
						),
						'remove' => array(
							'type'     => 'array',
							'required' => false,
							'maxItems' => Store::MAX_ITEMS,
							'items'    => array(
								'type'    => 'integer',
								'minimum' => 1,
							),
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
						'flag'         => array(
							'type' => 'string',
							'enum' => array_merge( array( 'none' ), \Office\Core\Nodes::FLAGS ),
						),
						'due_on'       => array( 'type' => array( 'string', 'null' ) ),
						'estimate_min' => array( 'type' => array( 'integer', 'null' ) ),
						'category_id'      => array( 'type' => array( 'integer', 'null' ) ),
						'description_html' => array( 'type' => array( 'string', 'null' ) ),
					),
				),
				array(
					'methods'             => \WP_REST_Server::DELETABLE,
					'callback'            => array( $this, 'delete' ),
					'permission_callback' => array( $this, 'can_manage' ),
				),
			)
		);
	}

	/**
	 * GET /plan/sort: прежние строки разбора и проекты с задачами для мастера.
	 *
	 * @return \WP_REST_Response
	 */
	public function sort_state() {
		return rest_ensure_response( \Office\Core\Plan_Sort::state( get_current_user_id() ) );
	}

	/**
	 * PUT /plan/sort/cleared: скрыть или вернуть результат мастера в календаре (данные не меняются).
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response
	 */
	public function sort_cleared( \WP_REST_Request $request ) {
		return rest_ensure_response( array( 'cleared' => \Office\Core\Plan_Sort::set_cleared( get_current_user_id(), (bool) $request['cleared'] ) ) );
	}

	/**
	 * POST /plan/sort: сохранение разбора одной транзакцией.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function sort_save( \WP_REST_Request $request ) {
		$result = \Office\Core\Plan_Sort::save( get_current_user_id(), $request['rows'], $request['remove'] ?? array() );
		return is_wp_error( $result ) ? $result : rest_ensure_response( $result );
	}

	/**
	 * POST /plan/layout: предложение раскладки результата мастера по дням, без записи.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function layout( \WP_REST_Request $request ) {
		$result = \Office\Core\Plan_Layout::preview( get_current_user_id(), $request['start'] );
		return is_wp_error( $result ) ? $result : rest_ensure_response( $result );
	}

	/**
	 * POST /plan/layout/apply: блоки по предложению одной транзакцией; повтор того же предложения дублей не создаёт.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function layout_apply( \WP_REST_Request $request ) {
		if ( strlen( (string) $request->get_body() ) > \Office\Core\Plan_Layout::BODY_MAX ) {
			return \Office\Core\Db::bad( 'office_too_big', 'Слишком большой запрос раскладки.' );
		}
		$result = \Office\Core\Plan_Layout::apply( get_current_user_id(), $request['blocks'] );
		return is_wp_error( $result ) ? $result : rest_ensure_response( $result );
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
	 * Правка дела: отметка, название, метка, срок, оценка, категория.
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
		foreach ( array( 'flag', 'due_on', 'estimate_min', 'category_id', 'description_html' ) as $key ) {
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
