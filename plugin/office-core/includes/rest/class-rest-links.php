<?php
/**
 * REST: зависимости задач.
 *
 * @package Office\Core
 */

namespace Office\Core\Rest;

use Office\Core\Links as Store;

defined( 'ABSPATH' ) || exit;

/**
 * GET/POST /nodes/{id}/links, DELETE /nodes/{id}/links/{other_id}. Всё только для office_manage: клиентам зависимости
 * закрыты (DECISIONS № 445, 452). Каждый ответ — состояние блока: before, after, waiting.
 */
final class Links extends Base {

	/**
	 * Регистрирует маршруты.
	 */
	public function register(): void {
		register_rest_route(
			self::NS,
			'/nodes/(?P<id>\d+)/links',
			array(
				'args' => array( 'id' => self::id_arg() ),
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
						'other_id'  => self::id_arg(),
						'direction' => array(
							'type'     => 'string',
							'required' => true,
							'enum'     => Store::DIRECTIONS,
						),
					),
				),
			)
		);

		register_rest_route(
			self::NS,
			'/nodes/(?P<id>\d+)/links/(?P<other_id>\d+)',
			array(
				'methods'             => \WP_REST_Server::DELETABLE,
				'callback'            => array( $this, 'delete' ),
				'permission_callback' => array( $this, 'can_manage' ),
				'args'                => array(
					'id'       => self::id_arg(),
					'other_id' => self::id_arg(),
				),
			)
		);
	}

	/**
	 * Состояние блока.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function index( \WP_REST_Request $request ) {
		$node = self::task( (int) $request['id'] );
		return is_wp_error( $node ) ? $node : rest_ensure_response( Store::for_node( $node['id'] ) );
	}

	/**
	 * Добавление связи: 201 — новая, 200 — такая уже есть.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function create( \WP_REST_Request $request ) {
		$result = Store::add( (int) $request['id'], (int) $request['other_id'], (string) $request['direction'] );
		if ( is_wp_error( $result ) ) {
			return $result;
		}
		$response = rest_ensure_response( $result );
		$response->set_status( $result['created'] ? 201 : 200 );
		return $response;
	}

	/**
	 * Снятие связи.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function delete( \WP_REST_Request $request ) {
		$node = self::task( (int) $request['id'] );
		if ( is_wp_error( $node ) ) {
			return $node;
		}
		if ( \Office\Core\Nodes::is_hidden( $node ) ) {
			return new \WP_Error( 'office_archived', 'Задача в архиве. Сначала верни.', array( 'status' => 409 ) );
		}
		$result = Store::remove( $node['id'], (int) $request['other_id'] );
		return is_wp_error( $result ) ? $result : rest_ensure_response( $result );
	}

	/**
	 * Задача или подзадача: у проекта и направления зависимостей нет.
	 *
	 * @param int $id Узел.
	 * @return array<string,mixed>|\WP_Error
	 */
	private static function task( int $id ) {
		$node = self::readable_node( $id );
		if ( is_wp_error( $node ) ) {
			return $node;
		}
		if ( $node['depth'] < 2 ) {
			return new \WP_Error( 'office_bad_link', 'Зависимости есть у задач и подзадач.', array( 'status' => 400 ) );
		}
		return $node;
	}
}
