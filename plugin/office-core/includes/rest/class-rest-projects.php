<?php
/**
 * REST: проекты.
 *
 * @package Office\Core
 */

namespace Office\Core\Rest;

use Office\Core\Groups;
use Office\Core\Projects as Store;

defined( 'ABSPATH' ) || exit;

/**
 * GET /projects, POST /projects. Дерево проекта (GET /projects/{id}/tree) — шаг 3.2.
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
