<?php
/**
 * REST: файлы.
 *
 * @package Office\Core
 */

namespace Office\Core\Rest;

use Office\Core\Db;
use Office\Core\Files as Store;

defined( 'ABSPATH' ) || exit;

/**
 * POST /files (multipart), DELETE /files/{id}, GET /nodes/{id}/files.
 */
final class Files extends Base {

	/**
	 * Регистрирует маршруты.
	 */
	public function register(): void {
		register_rest_route(
			self::NS,
			'/files',
			array(
				'methods'             => \WP_REST_Server::CREATABLE,
				'callback'            => array( $this, 'create' ),
				'permission_callback' => array( $this, 'can_manage' ),
				'args'                => array( 'node_id' => self::id_arg() ),
			)
		);

		register_rest_route(
			self::NS,
			'/files/(?P<id>\d+)',
			array(
				'methods'             => \WP_REST_Server::DELETABLE,
				'callback'            => array( $this, 'delete' ),
				'permission_callback' => array( $this, 'can_manage' ),
				'args'                => array( 'id' => self::id_arg() ),
			)
		);

		register_rest_route(
			self::NS,
			'/nodes/(?P<id>\d+)/files',
			array(
				'methods'             => \WP_REST_Server::READABLE,
				'callback'            => array( $this, 'index' ),
				'permission_callback' => array( $this, 'can_manage' ),
				'args'                => array( 'id' => self::id_arg() ),
			)
		);
	}

	/**
	 * Файлы задачи.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function index( \WP_REST_Request $request ) {
		$node = self::readable_node( (int) $request['id'] );
		return is_wp_error( $node ) ? $node : rest_ensure_response( Store::for_node( $node['id'] ) );
	}

	/**
	 * Загрузка: поле file, node_id.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function create( \WP_REST_Request $request ) {
		$files = $request->get_file_params();
		if ( empty( $files['file'] ) || ! is_array( $files['file'] ) ) {
			return Db::bad( 'office_upload', 'Файл не получен. Возможно, он больше лимита хостинга.' );
		}
		$file = Store::upload( (int) $request['node_id'], $files['file'], get_current_user_id() );
		if ( is_wp_error( $file ) ) {
			return $file;
		}
		$response = rest_ensure_response( $file );
		$response->set_status( 201 );
		return $response;
	}

	/**
	 * Удаление файла.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function delete( \WP_REST_Request $request ) {
		$result = Store::delete( (int) $request['id'] );
		return is_wp_error( $result ) ? $result : rest_ensure_response( $result );
	}
}
