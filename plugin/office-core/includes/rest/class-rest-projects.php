<?php
/**
 * REST: проекты.
 *
 * @package Office\Core
 */

namespace Office\Core\Rest;

use Office\Core\Groups;
use Office\Core\Nodes;
use Office\Core\Projects as Store;

defined( 'ABSPATH' ) || exit;

/**
 * GET /projects, POST /projects, POST /projects/reorder, GET /projects/{id}/tree.
 */
final class Projects extends Base {

	/**
	 * Регистрирует маршруты.
	 */
	public function register(): void {
		register_rest_route(
			self::NS,
			'/projects',
			array(
				array(
					'methods'             => \WP_REST_Server::READABLE,
					'callback'            => array( $this, 'index' ),
					'permission_callback' => array( $this, 'can_read' ),
					'args'                => array(
						'group' => array(
							'type'    => 'integer',
							'minimum' => 1,
						),
					),
				),
				array(
					'methods'             => \WP_REST_Server::CREATABLE,
					'callback'            => array( $this, 'create' ),
					'permission_callback' => array( $this, 'can_manage' ),
					'args'                => array(
						'title'    => self::line_arg( Store::TITLE_MAX ),
						'group_id' => self::id_arg(),
					),
				),
			)
		);

		register_rest_route(
			self::NS,
			'/projects/reorder',
			array(
				'methods'             => \WP_REST_Server::CREATABLE,
				'callback'            => array( $this, 'reorder' ),
				'permission_callback' => array( $this, 'can_manage' ),
				'args'                => array(
					'group_id' => self::id_arg(),
					'ids'      => array(
						'type'              => 'array',
						'required'          => true,
						'minItems'          => 1,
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
			'/projects/(?P<id>\d+)/tree',
			array(
				'methods'             => \WP_REST_Server::READABLE,
				'callback'            => array( $this, 'tree' ),
				'permission_callback' => array( $this, 'can_read' ),
				'args'                => array( 'id' => self::id_arg() ),
			)
		);
	}

	/**
	 * Активное дерево проекта: направления, задачи, подзадачи.
	 * Чужой и архивный проект — 404, чтобы не выдавать, что он есть.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function tree( \WP_REST_Request $request ) {
		$id      = (int) $request['id'];
		$project = Store::get( $id );
		if ( ! $project || $project['archived'] || ! office_can_read_project( get_current_user_id(), $id ) ) {
			return self::not_found( 'Проект не найден.' );
		}
		unset( $project['directions'] );
		return rest_ensure_response(
			array(
				'project'    => $project,
				'directions' => Nodes::tree( $id ),
			)
		);
	}

	/**
	 * Активные проекты, доступные текущему пользователю.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 */
	public function index( \WP_REST_Request $request ): \WP_REST_Response {
		$group = isset( $request['group'] ) ? (int) $request['group'] : null;
		return rest_ensure_response( Store::visible( get_current_user_id(), $group ) );
	}

	/**
	 * Ручной порядок проектов внутри группы (DECISIONS № 385). Отвечает проектами группы в новом порядке.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function reorder( \WP_REST_Request $request ) {
		$group_id = (int) $request['group_id'];
		if ( ! Groups::exists( $group_id ) ) {
			return new \WP_Error( 'office_bad_group', 'Такой группы нет. Обнови страницу.', array( 'status' => 400 ) );
		}
		$result = Store::reorder( $group_id, array_map( 'intval', (array) $request['ids'] ) );
		return is_wp_error( $result ) ? $result : rest_ensure_response( Store::visible( get_current_user_id(), $group_id ) );
	}

	/**
	 * Новый проект с направлением «Общее».
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function create( \WP_REST_Request $request ) {
		$title = (string) $request['title'];
		$check = self::check_line( $title, Store::TITLE_MAX, 'Название проекта' );
		if ( is_wp_error( $check ) ) {
			return $check;
		}

		$group_id = (int) $request['group_id'];
		if ( ! Groups::exists( $group_id ) ) {
			return new \WP_Error( 'office_bad_group', 'Такой группы нет. Обнови страницу.', array( 'status' => 400 ) );
		}

		$project = Store::create( $title, $group_id, get_current_user_id() );
		if ( is_wp_error( $project ) ) {
			return $project;
		}
		$response = rest_ensure_response( $project );
		$response->set_status( 201 );
		return $response;
	}
}
