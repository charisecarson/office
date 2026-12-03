<?php
/**
 * REST: типы проектов.
 *
 * @package Office\Core
 */

namespace Office\Core\Rest;

use Office\Core\Project_Types as Store;

defined( 'ABSPATH' ) || exit;

/**
 * GET/POST /project-types, PATCH/DELETE /project-types/{id}, POST /project-types/reorder. Всё только для office_manage.
 */
final class Project_Types extends Base {

	/**
	 * Регистрирует маршруты.
	 */
	public function register(): void {
		register_rest_route(
			self::NS,
			'/project-types',
			array(
				array(
					'methods'             => \WP_REST_Server::READABLE,
					'callback'            => static fn() => rest_ensure_response( Store::all() ),
					'permission_callback' => array( $this, 'can_manage' ),
				),
				array(
					'methods'             => \WP_REST_Server::CREATABLE,
					'callback'            => array( $this, 'create' ),
					'permission_callback' => array( $this, 'can_manage' ),
					'args'                => array( 'name' => self::line_arg( Store::NAME_MAX ) ),
				),
			)
		);

		register_rest_route(
			self::NS,
			'/project-types/reorder',
			array(
				'methods'             => \WP_REST_Server::CREATABLE,
				'callback'            => array( $this, 'reorder' ),
				'permission_callback' => array( $this, 'can_manage' ),
				'args'                => array(
					'ids' => array(
						'type'              => 'array',
						'required'          => true,
						'minItems'          => 1,
						'maxItems'          => Store::MAX,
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
			'/project-types/(?P<id>\d+)',
			array(
				'args' => array( 'id' => self::id_arg() ),
				array(
					'methods'             => 'PATCH',
					'callback'            => array( $this, 'update' ),
					'permission_callback' => array( $this, 'can_manage' ),
					'args'                => array( 'name' => self::line_arg( Store::NAME_MAX ) ),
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
	 * Новый тип.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function create( \WP_REST_Request $request ) {
		$name  = (string) $request['name'];
		$check = $this->check_name( $name );
		if ( is_wp_error( $check ) ) {
			return $check;
		}
		$type = Store::create( $name );
		if ( is_wp_error( $type ) ) {
			return $type;
		}
		$response = rest_ensure_response( $type );
		$response->set_status( 201 );
		return $response;
	}

	/**
	 * Переименование.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function update( \WP_REST_Request $request ) {
		$id = (int) $request['id'];
		if ( ! Store::exists( $id ) ) {
			return self::not_found( 'Тип не найден.' );
		}
		$name  = (string) $request['name'];
		$check = $this->check_name( $name, $id );
		if ( is_wp_error( $check ) ) {
			return $check;
		}
		$type = Store::rename( $id, $name );
		return is_wp_error( $type ) ? $type : rest_ensure_response( $type );
	}

	/**
	 * Удаление: проекты остаются без типа.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function delete( \WP_REST_Request $request ) {
		$result = Store::delete( (int) $request['id'] );
		return is_wp_error( $result ) ? $result : rest_ensure_response( array( 'deleted' => true ) );
	}

	/**
	 * Новый порядок.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function reorder( \WP_REST_Request $request ) {
		$result = Store::reorder( array_map( 'intval', (array) $request['ids'] ) );
		return is_wp_error( $result ) ? $result : rest_ensure_response( Store::all() );
	}

	/**
	 * Название: не пустое, не длиннее лимита, не занято.
	 *
	 * @param string $name      Нормализованное название.
	 * @param int    $except_id Переименуемый тип.
	 * @return true|\WP_Error
	 */
	private function check_name( string $name, int $except_id = 0 ) {
		$check = self::check_line( $name, Store::NAME_MAX, 'Название типа' );
		if ( is_wp_error( $check ) ) {
			return $check;
		}
		if ( Store::name_taken( $name, $except_id ) ) {
			return new \WP_Error( 'office_type_exists', 'Тип с таким названием уже есть.', array( 'status' => 409 ) );
		}
		return true;
	}
}
