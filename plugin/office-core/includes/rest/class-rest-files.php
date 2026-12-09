<?php
/**
 * REST: файлы.
 *
 * @package Office\Core
 */

namespace Office\Core\Rest;

use Office\Core\Db;
use Office\Core\Files as Store;
use Office\Core\Projects;

defined( 'ABSPATH' ) || exit;

/**
 * POST /files (multipart), DELETE /files/{id}, POST /files/bulk-delete (выбранные файлы задачи или проекта), GET и DELETE /nodes/{id}/files,
 * GET и DELETE /projects/{id}/files.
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
			'/files/bulk-delete',
			array(
				'methods'             => \WP_REST_Server::CREATABLE,
				'callback'            => array( $this, 'bulk_delete' ),
				'permission_callback' => array( $this, 'can_manage' ),
				'args'                => array(
					'node_id' => self::id_arg(),
					'ids'     => array(
						'type'     => 'array',
						'required' => true,
						'minItems' => 1,
						'maxItems' => Store::BULK_MAX,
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
			'/projects/(?P<id>\d+)/files',
			array(
				array(
					'methods'             => \WP_REST_Server::READABLE,
					'callback'            => array( $this, 'project' ),
					'permission_callback' => array( $this, 'can_manage' ),
					'args'                => array( 'id' => self::id_arg() ),
				),
				array(
					'methods'             => \WP_REST_Server::DELETABLE,
					'callback'            => array( $this, 'clear_project' ),
					'permission_callback' => array( $this, 'can_manage' ),
					'args'                => array( 'id' => self::id_arg() ),
				),
			)
		);

		register_rest_route(
			self::NS,
			'/nodes/(?P<id>\d+)/files',
			array(
				array(
					'methods'             => \WP_REST_Server::READABLE,
					'callback'            => array( $this, 'index' ),
					'permission_callback' => array( $this, 'can_manage' ),
					'args'                => array(
						'id'    => self::id_arg(),
						'scope' => array(
							'type'    => 'string',
							'enum'    => array( 'node', 'project' ),
							'default' => 'node',
						),
					),
				),
				array(
					'methods'             => \WP_REST_Server::DELETABLE,
					'callback'            => array( $this, 'clear_node' ),
					'permission_callback' => array( $this, 'can_manage' ),
					'args'                => array( 'id' => self::id_arg() ),
				),
			)
		);
	}

	/**
	 * Файлы проекта (вкладка «Файлы»): только владелица и только при включённой настройке проекта.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function project( \WP_REST_Request $request ) {
		$node = self::project_node( (int) $request['id'], false );
		if ( is_wp_error( $node ) ) {
			return $node;
		}
		if ( ! office_can_read_project( get_current_user_id(), $node['id'] ) ) {
			return self::not_found( 'Проект не найден. Обнови страницу.' );
		}
		if ( ! Projects::tab_on( $node['id'], 'files' ) ) {
			return Db::conflict( 'office_files_off', 'Вкладка «Файлы» в этом проекте выключена. Включить её можно в настройках проекта.' );
		}
		return rest_ensure_response( Store::for_project( $node['id'] ) );
	}

	/**
	 * Удалить все файлы проекта, которые показывает вкладка «Файлы». Нужна включённая настройка и проект не в архиве.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function clear_project( \WP_REST_Request $request ) {
		$node = self::project_node( (int) $request['id'] );
		if ( is_wp_error( $node ) ) {
			return $node;
		}
		if ( ! office_can_read_project( get_current_user_id(), $node['id'] ) ) {
			return self::not_found( 'Проект не найден. Обнови страницу.' );
		}
		if ( ! Projects::tab_on( $node['id'], 'files' ) ) {
			return Db::conflict( 'office_files_off', 'Вкладка «Файлы» в этом проекте выключена. Включить её можно в настройках проекта.' );
		}
		$result = Store::delete_for_project( $node['id'] );
		return is_wp_error( $result ) ? $result : rest_ensure_response( $result );
	}

	/**
	 * Задача или подзадача, в которой можно удалять файлы: есть у владелицы, не в архиве.
	 *
	 * @param int $id Узел.
	 * @return array<string,mixed>|\WP_Error
	 */
	private static function task_for_write( int $id ) {
		$node = self::readable_node( $id );
		if ( is_wp_error( $node ) ) {
			return $node;
		}
		if ( $node['depth'] < 2 ) {
			return Db::bad( 'office_bad_target', 'Файлы есть у проекта и задач.' );
		}
		if ( \Office\Core\Nodes::is_hidden( $node ) ) {
			return Db::conflict( 'office_archived', 'Это в архиве. Сначала верни.' );
		}
		return $node;
	}

	/**
	 * Удалить все файлы задачи, которые показывает её вкладка «Файлы».
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function clear_node( \WP_REST_Request $request ) {
		$node = self::task_for_write( (int) $request['id'] );
		if ( is_wp_error( $node ) ) {
			return $node;
		}
		$result = Store::delete_for_node( $node['id'] );
		return is_wp_error( $result ) ? $result : rest_ensure_response( $result );
	}

	/**
	 * Удалить выбранные файлы одной командой. node_id — задача (подзадача) или проект, из вкладки «Файлы» которого выбраны файлы;
	 * каждый id должен быть среди файлов этой вкладки, иначе 404 и ничего не удаляется.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function bulk_delete( \WP_REST_Request $request ) {
		$node_id = (int) $request['node_id'];
		$ids     = array_map( 'intval', (array) $request['ids'] );
		$row     = \Office\Core\Nodes::row( $node_id );
		if ( $row && 0 === $row['depth'] ) {
			$node = self::project_node( $node_id );
			if ( is_wp_error( $node ) ) {
				return $node;
			}
			if ( ! office_can_read_project( get_current_user_id(), $node['id'] ) ) {
				return self::not_found( 'Проект не найден. Обнови страницу.' );
			}
			if ( ! Projects::tab_on( $node['id'], 'files' ) ) {
				return Db::conflict( 'office_files_off', 'Вкладка «Файлы» в этом проекте выключена. Включить её можно в настройках проекта.' );
			}
			$allowed = Store::for_project( $node['id'] );
		} else {
			$node = self::task_for_write( $node_id );
			if ( is_wp_error( $node ) ) {
				return $node;
			}
			$allowed = Store::for_node( $node['id'] );
		}
		$result = Store::delete_many( $ids, array_map( static fn( $f ) => (int) $f['id'], $allowed ) );
		return is_wp_error( $result ) ? $result : rest_ensure_response( $result );
	}

	/**
	 * Файлы задачи (или всего проекта при scope=project — для вставки картинки в пост).
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function index( \WP_REST_Request $request ) {
		$node = self::readable_node( (int) $request['id'] );
		if ( is_wp_error( $node ) ) {
			return $node;
		}
		if ( 'project' === (string) $request['scope'] ) {
			$project_id = 0 === (int) $node['depth'] ? (int) $node['id'] : (int) ( $node['project_id'] ?? 0 );
			if ( $project_id > 0 ) {
				return rest_ensure_response( Store::for_project( $project_id ) );
			}
		}
		return rest_ensure_response( Store::for_node( $node['id'] ) );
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
