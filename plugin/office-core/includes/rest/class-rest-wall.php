<?php
/**
 * REST: стена карточек (сводная проекта и справочник).
 *
 * @package Office\Core
 */

namespace Office\Core\Rest;

use Office\Core\Projects;
use Office\Core\Sections;
use Office\Core\Wall as Store;

defined( 'ABSPATH' ) || exit;

/**
 * GET /projects/{id}/wall, GET /reference, POST /notes/reorder.
 */
final class Wall extends Base {

	/**
	 * Регистрирует маршруты.
	 */
	public function register(): void {
		register_rest_route(
			self::NS,
			'/projects/(?P<id>\d+)/wall',
			array(
				'methods'             => \WP_REST_Server::READABLE,
				'callback'            => array( $this, 'wall' ),
				'permission_callback' => array( $this, 'can_manage' ),
				'args'                => array( 'id' => self::id_arg() ),
			)
		);

		register_rest_route(
			self::NS,
			'/projects/(?P<id>\d+)/wall/sections',
			array(
				'methods'             => 'PUT',
				'callback'            => array( $this, 'save_project_sections' ),
				'permission_callback' => array( $this, 'can_manage' ),
				'args'                => array(
					'id'       => self::id_arg(),
					'sections' => array(
						'type'     => 'array',
						'required' => true,
					),
				),
			)
		);

		register_rest_route(
			self::NS,
			'/projects/(?P<id>\d+)/wall/cards/(?P<other_id>\d+)/section',
			array(
				'methods'             => \WP_REST_Server::CREATABLE,
				'callback'            => array( $this, 'move_project_card' ),
				'permission_callback' => array( $this, 'can_manage' ),
				'args'                => array(
					'id'         => self::id_arg(),
					'other_id'   => self::id_arg(),
					'section_id' => array(
						'type'     => 'integer',
						'minimum'  => 0,
						'required' => true,
					),
				),
			)
		);

		register_rest_route(
			self::NS,
			'/projects/(?P<id>\d+)/wall/cards/(?P<other_id>\d+)/favorite',
			array(
				'methods'             => \WP_REST_Server::CREATABLE,
				'callback'            => array( $this, 'favorite_project_card' ),
				'permission_callback' => array( $this, 'can_manage' ),
				'args'                => array(
					'id'       => self::id_arg(),
					'other_id' => self::id_arg(),
					'favorite' => array(
						'type'     => 'boolean',
						'required' => true,
					),
				),
			)
		);

		register_rest_route(
			self::NS,
			'/projects/(?P<id>\d+)/wall/cards/(?P<other_id>\d+)/pin',
			array(
				'methods'             => \WP_REST_Server::CREATABLE,
				'callback'            => array( $this, 'pin_project_card' ),
				'permission_callback' => array( $this, 'can_manage' ),
				'args'                => array(
					'id'       => self::id_arg(),
					'other_id' => self::id_arg(),
					'pinned'   => array(
						'type'     => 'boolean',
						'required' => true,
					),
				),
			)
		);

		// Справочник общий для всех проектов: читает только тот, кто управляет офисом.
		register_rest_route(
			self::NS,
			'/reference',
			array(
				'methods'             => \WP_REST_Server::READABLE,
				'callback'            => array( $this, 'reference' ),
				'permission_callback' => array( $this, 'can_manage' ),
			)
		);

		register_rest_route(
			self::NS,
			'/reference/sections',
			array(
				'methods'             => 'PUT',
				'callback'            => array( $this, 'save_sections' ),
				'permission_callback' => array( $this, 'can_manage' ),
				'args'                => array(
					'sections' => array(
						'type'     => 'array',
						'required' => true,
					),
				),
			)
		);

		register_rest_route(
			self::NS,
			'/reference/cards/(?P<id>\d+)/section',
			array(
				'methods'             => \WP_REST_Server::CREATABLE,
				'callback'            => array( $this, 'move' ),
				'permission_callback' => array( $this, 'can_manage' ),
				'args'                => array(
					'id'         => self::id_arg(),
					'section_id' => array(
						'type'     => 'integer',
						'minimum'  => 0,
						'required' => true,
					),
				),
			)
		);

		register_rest_route(
			self::NS,
			'/reference/cards/(?P<id>\d+)/favorite',
			array(
				'methods'             => \WP_REST_Server::CREATABLE,
				'callback'            => array( $this, 'favorite' ),
				'permission_callback' => array( $this, 'can_manage' ),
				'args'                => array(
					'id'       => self::id_arg(),
					'favorite' => array(
						'type'     => 'boolean',
						'required' => true,
					),
				),
			)
		);

		register_rest_route(
			self::NS,
			'/reference/cards/(?P<id>\d+)/pin',
			array(
				'methods'             => \WP_REST_Server::CREATABLE,
				'callback'            => array( $this, 'pin' ),
				'permission_callback' => array( $this, 'can_manage' ),
				'args'                => array(
					'id'     => self::id_arg(),
					'pinned' => array(
						'type'     => 'boolean',
						'required' => true,
					),
				),
			)
		);

		register_rest_route(
			self::NS,
			'/notes/reorder',
			array(
				'methods'             => \WP_REST_Server::CREATABLE,
				'callback'            => array( $this, 'reorder' ),
				'permission_callback' => array( $this, 'can_manage' ),
				'args'                => array(
					'scope'      => array(
						'type'     => 'string',
						'enum'     => array( 'wall', 'reference' ),
						'required' => true,
					),
					'project_id' => array(
						'type'    => 'integer',
						'minimum' => 1,
					),
					'ids'        => array(
						'type'              => 'array',
						'required'          => true,
						'maxItems'          => Store::MAX_CARDS,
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
	}

	/**
	 * Сводная проекта. Чужой и архивный проект — 404, как у дерева и доски.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function wall( \WP_REST_Request $request ) {
		$id      = (int) $request['id'];
		$project = Projects::get( $id );
		if ( ! $project || $project['archived'] || ! office_can_read_project( get_current_user_id(), $id ) ) {
			return self::not_found( 'Проект не найден.' );
		}
		return rest_ensure_response( Store::get( $id ) );
	}

	/**
	 * Справочник.
	 *
	 * @return \WP_REST_Response
	 */
	public function reference() {
		return rest_ensure_response( Store::get( null ) );
	}

	/**
	 * Разделы справочника: список целиком в новом порядке; убранные разделы удаляются, их карточки остаются без раздела.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function save_sections( \WP_REST_Request $request ) {
		$result = Sections::replace( $request['sections'] );
		return is_wp_error( $result ) ? $result : rest_ensure_response( $result );
	}

	/**
	 * Разделы информации проекта: список целиком в новом порядке; убранные разделы удаляются, их карточки остаются без раздела.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function save_project_sections( \WP_REST_Request $request ) {
		$result = Sections::replace( $request['sections'], (int) $request['id'] );
		return is_wp_error( $result ) ? $result : rest_ensure_response( $result );
	}

	/**
	 * Перенос карточки справочника в раздел.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function move( \WP_REST_Request $request ) {
		$result = Store::move( (int) $request['id'], (int) $request['section_id'] );
		return is_wp_error( $result ) ? $result : rest_ensure_response( $result );
	}

	/**
	 * Перенос карточки информации проекта в раздел этого проекта.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function move_project_card( \WP_REST_Request $request ) {
		$result = Store::move( (int) $request['other_id'], (int) $request['section_id'], (int) $request['id'] );
		return is_wp_error( $result ) ? $result : rest_ensure_response( $result );
	}

	/**
	 * Отметка «избранное» у карточки справочника.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function favorite( \WP_REST_Request $request ) {
		$result = Store::favorite( (int) $request['id'], (bool) $request['favorite'] );
		return is_wp_error( $result ) ? $result : rest_ensure_response( $result );
	}

	/**
	 * Отметка «избранное» у карточки информации проекта.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function favorite_project_card( \WP_REST_Request $request ) {
		$result = Store::favorite( (int) $request['other_id'], (bool) $request['favorite'], (int) $request['id'] );
		return is_wp_error( $result ) ? $result : rest_ensure_response( $result );
	}

	/**
	 * Отметка «закреплено» у карточки справочника.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function pin( \WP_REST_Request $request ) {
		$result = Store::pin( (int) $request['id'], (bool) $request['pinned'] );
		return is_wp_error( $result ) ? $result : rest_ensure_response( $result );
	}

	/**
	 * Отметка «закреплено» у карточки информации проекта.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function pin_project_card( \WP_REST_Request $request ) {
		$result = Store::pin( (int) $request['other_id'], (bool) $request['pinned'], (int) $request['id'] );
		return is_wp_error( $result ) ? $result : rest_ensure_response( $result );
	}

	/**
	 * Порядок карточек: полный список id стены в новом порядке.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function reorder( \WP_REST_Request $request ) {
		$scope = (string) $request['scope'];
		if ( 'wall' === $scope && ! $request['project_id'] ) {
			return new \WP_Error( 'office_bad_target', 'Для информации проекта нужен project_id.', array( 'status' => 400 ) );
		}
		$result = Store::reorder( $scope, 'wall' === $scope ? (int) $request['project_id'] : null, array_map( 'intval', (array) $request['ids'] ) );
		return is_wp_error( $result ) ? $result : rest_ensure_response( $result );
	}
}
