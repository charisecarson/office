<?php
/**
 * REST: сбор материалов проекта.
 *
 * @package Office\Core
 */

namespace Office\Core\Rest;

use Office\Core\Db;
use Office\Core\Files;
use Office\Core\Materials as Store;
use Office\Core\Text;

defined( 'ABSPATH' ) || exit;

/**
 * GET/POST /projects/{id}/materials, POST /projects/{id}/materials/reorder, PATCH/DELETE /materials/{id},
 * POST /materials/{id}/files. Всё только для office_manage: клиентам сбор материалов закрыт (DECISIONS № 443, 479).
 * Каждый ответ — состояние блока: items, received, total.
 */
final class Materials extends Base {

	/**
	 * Регистрирует маршруты.
	 */
	public function register(): void {
		$fields = array(
			'title' => array(
				'type'              => 'string',
				'minLength'         => 1,
				'maxLength'         => Store::TITLE_MAX * 2,
				'sanitize_callback' => static fn( $value ) => Text::line( $value ),
				'validate_callback' => 'rest_validate_request_arg',
			),
			'note'  => array(
				'type'              => 'string',
				'maxLength'         => Store::NOTE_MAX * 2,
				'sanitize_callback' => static fn( $value ) => Text::line( $value ),
				'validate_callback' => 'rest_validate_request_arg',
			),
			'state' => array(
				'type' => 'string',
				'enum' => Store::STATES,
			),
		);

		register_rest_route(
			self::NS,
			'/projects/(?P<id>\d+)/materials',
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
					'args'                => array_merge( $fields, array( 'title' => $fields['title'] + array( 'required' => true ) ) ),
				),
			)
		);

		register_rest_route(
			self::NS,
			'/projects/(?P<id>\d+)/materials/reorder',
			array(
				'methods'             => \WP_REST_Server::CREATABLE,
				'callback'            => array( $this, 'reorder' ),
				'permission_callback' => array( $this, 'can_manage' ),
				'args'                => array(
					'id'  => self::id_arg(),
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
			'/materials/(?P<id>\d+)',
			array(
				'args' => array( 'id' => self::id_arg() ),
				array(
					'methods'             => 'PATCH',
					'callback'            => array( $this, 'update' ),
					'permission_callback' => array( $this, 'can_manage' ),
					'args'                => $fields,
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
			'/materials/(?P<id>\d+)/files',
			array(
				'methods'             => \WP_REST_Server::CREATABLE,
				'callback'            => array( $this, 'upload' ),
				'permission_callback' => array( $this, 'can_manage' ),
				'args'                => array( 'id' => self::id_arg() ),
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
		$project = self::project_node( (int) $request['id'], false );
		return is_wp_error( $project ) ? $project : rest_ensure_response( Store::for_project( $project['id'] ) );
	}

	/**
	 * Новый пункт.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function create( \WP_REST_Request $request ) {
		$project = self::project_node( (int) $request['id'] );
		if ( is_wp_error( $project ) ) {
			return $project;
		}
		$title = (string) $request['title'];
		$note  = (string) ( $request['note'] ?? '' );
		$check = $this->check( $title, $note );
		if ( is_wp_error( $check ) ) {
			return $check;
		}
		$result = Store::create( $project['id'], $title, $note, (string) ( $request['state'] ?? Store::DEFAULT_STATE ) );
		if ( is_wp_error( $result ) ) {
			return $result;
		}
		$response = rest_ensure_response( $result );
		$response->set_status( 201 );
		return $response;
	}

	/**
	 * Правка пункта.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function update( \WP_REST_Request $request ) {
		$row = $this->writable( (int) $request['id'] );
		if ( is_wp_error( $row ) ) {
			return $row;
		}
		$fields = array();
		foreach ( array( 'title', 'note', 'state' ) as $key ) {
			if ( null !== $request->get_param( $key ) ) {
				$fields[ $key ] = (string) $request->get_param( $key );
			}
		}
		$check = $this->check( $fields['title'] ?? $row['title'], $fields['note'] ?? $row['note'] );
		if ( is_wp_error( $check ) ) {
			return $check;
		}
		$result = Store::update( $row, $fields );
		return is_wp_error( $result ) ? $result : rest_ensure_response( $result );
	}

	/**
	 * Удаление пункта вместе с файлами.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function delete( \WP_REST_Request $request ) {
		$row = $this->writable( (int) $request['id'] );
		if ( is_wp_error( $row ) ) {
			return $row;
		}
		$result = Store::delete( $row );
		return is_wp_error( $result ) ? $result : rest_ensure_response( $result );
	}

	/**
	 * Новый порядок.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function reorder( \WP_REST_Request $request ) {
		$project = self::project_node( (int) $request['id'] );
		if ( is_wp_error( $project ) ) {
			return $project;
		}
		$result = Store::reorder( $project['id'], array_map( 'intval', (array) $request['ids'] ) );
		return is_wp_error( $result ) ? $result : rest_ensure_response( $result );
	}

	/**
	 * Загрузка файла к пункту: поле file. Ответ — состояние блока.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function upload( \WP_REST_Request $request ) {
		$row = $this->writable( (int) $request['id'] );
		if ( is_wp_error( $row ) ) {
			return $row;
		}
		$files = $request->get_file_params();
		if ( empty( $files['file'] ) || ! is_array( $files['file'] ) ) {
			return Db::bad( 'office_upload', 'Файл не получен. Возможно, он больше лимита хостинга.' );
		}
		if ( count( Files::for_materials( array( $row['id'] ) )[ $row['id'] ] ?? array() ) >= Store::FILES_MAX ) {
			return Db::conflict( 'office_too_many', sprintf( 'К пункту не больше %d файлов.', Store::FILES_MAX ) );
		}
		$file = Files::upload( $row['project_id'], $files['file'], get_current_user_id(), $row['id'] );
		if ( is_wp_error( $file ) ) {
			return $file;
		}
		$response = rest_ensure_response( Store::for_project( $row['project_id'] ) + array( 'file_id' => $file['id'] ) );
		$response->set_status( 201 );
		return $response;
	}

	/**
	 * Пункт, в который можно писать: есть и проект не в архиве.
	 *
	 * @param int $id Пункт.
	 * @return array<string,mixed>|\WP_Error
	 */
	private function writable( int $id ) {
		$row = Store::row( $id );
		if ( ! $row ) {
			return self::not_found( 'Пункт не найден. Обнови страницу.' );
		}
		$project = self::project_node( $row['project_id'] );
		return is_wp_error( $project ) ? $project : $row;
	}

	/**
	 * Название и пояснение после нормализации.
	 *
	 * @param string $title Название.
	 * @param string $note  Пояснение.
	 * @return true|\WP_Error
	 */
	private function check( string $title, string $note ) {
		$check = self::check_line( $title, Store::TITLE_MAX, 'Название' );
		if ( is_wp_error( $check ) ) {
			return $check;
		}
		if ( Text::length( $note ) > Store::NOTE_MAX ) {
			return new \WP_Error( 'office_too_long', sprintf( 'Пояснение: не длиннее %d символов.', Store::NOTE_MAX ), array( 'status' => 400 ) );
		}
		return true;
	}
}
