<?php
/**
 * REST: канбан проекта.
 *
 * @package Office\Core
 */

namespace Office\Core\Rest;

use Office\Core\Board as Store;
use Office\Core\Projects;

defined( 'ABSPATH' ) || exit;

/**
 * GET /projects/{id}/board, POST /board/move.
 */
final class Board extends Base {

	/**
	 * Регистрирует маршруты.
	 */
	public function register(): void {
		register_rest_route(
			self::NS,
			'/projects/(?P<id>\d+)/board',
			array(
				'methods'             => \WP_REST_Server::READABLE,
				'callback'            => array( $this, 'show' ),
				'permission_callback' => array( $this, 'can_manage' ),
				'args'                => array( 'id' => self::id_arg() ),
			)
		);

		register_rest_route(
			self::NS,
			'/board/move',
			array(
				'methods'             => \WP_REST_Server::CREATABLE,
				'callback'            => array( $this, 'move' ),
				'permission_callback' => array( $this, 'can_manage' ),
				'args'                => array(
					'id'        => self::id_arg(),
					'status'    => array(
						'type'     => 'string',
						'enum'     => Projects::STATUSES,
						'required' => true,
					),
					'before_id' => array(
						'type'    => array( 'integer', 'null' ),
						'minimum' => 1,
						'default' => null,
					),
				),
			)
		);
	}

	/**
	 * Доска проекта. Чужой и архивный проект — 404, как у дерева.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function show( \WP_REST_Request $request ) {
		$id      = (int) $request['id'];
		$project = Projects::get( $id );
		if ( ! $project || $project['archived'] || ! office_can_read_project( get_current_user_id(), $id ) ) {
			return self::not_found( 'Проект не найден.' );
		}
		return rest_ensure_response( Store::get( $id ) );
	}

	/**
	 * Статус и место карточки.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function move( \WP_REST_Request $request ) {
		$before = $request['before_id'];
		$result = Store::move( (int) $request['id'], (string) $request['status'], null === $before ? null : (int) $before );
		return is_wp_error( $result ) ? $result : rest_ensure_response( $result );
	}
}
