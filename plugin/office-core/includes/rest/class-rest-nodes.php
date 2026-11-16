<?php
/**
 * REST: узлы дерева.
 *
 * @package Office\Core
 */

namespace Office\Core\Rest;

use Office\Core\Nodes as Store;
use Office\Core\Projects;

defined( 'ABSPATH' ) || exit;

/**
 * POST /nodes, PATCH /nodes/{id}, POST /nodes/{id}/move, /archive, /restore, DELETE /nodes/{id}, POST /archive/purge.
 * Срок, оценка, категория и «не показывать в календаре» — в PATCH /nodes/{id} (шаг 9.2).
 */
final class Nodes extends Base {

	/**
	 * Регистрирует маршруты.
	 */
	public function register(): void {
		register_rest_route(
			self::NS,
			'/nodes',
			array(
				'methods'             => \WP_REST_Server::CREATABLE,
				'callback'            => array( $this, 'create' ),
				'permission_callback' => array( $this, 'can_manage' ),
				'args'                => array(
					'parent_id' => self::id_arg(),
					'title'     => self::line_arg( Store::TITLE_MAX ),
				),
			)
		);

		register_rest_route(
			self::NS,
			'/nodes/(?P<id>\d+)',
			array(
				'args' => array( 'id' => self::id_arg() ),
				array(
					'methods'             => 'PATCH',
					'callback'            => array( $this, 'update' ),
					'permission_callback' => array( $this, 'can_manage' ),
					'args'                => array(
						'title'         => self::line_arg( Store::TITLE_MAX, false ),
						'status'        => self::enum_arg( Projects::STATUSES ),
						'flag'          => self::enum_arg( array_merge( array( 'none' ), Store::FLAGS ) ),
						'color'         => self::enum_arg( Projects::STATUSES ),
						'group_id'      => array(
							'type'    => 'integer',
							'minimum' => 1,
						),
						'has_board'     => array( 'type' => 'boolean' ),
						'client_hidden' => array( 'type' => 'boolean' ),
						'pinned'        => array( 'type' => 'boolean' ),
						'due_on'        => array( 'type' => array( 'string', 'null' ) ),
						'estimate_min'  => array( 'type' => array( 'integer', 'null' ) ),
						'category_id'   => array( 'type' => array( 'integer', 'null' ) ),
						'calendar_off'  => array( 'type' => 'boolean' ),
					),
				),
				array(
					'methods'             => \WP_REST_Server::DELETABLE,
					'callback'            => array( $this, 'delete' ),
					'permission_callback' => array( $this, 'can_manage' ),
					'args'                => array(
						'confirm' => array(
							'type'              => 'string',
							'maxLength'         => Store::TITLE_MAX * 2,
							'sanitize_callback' => static fn( $value ) => \Office\Core\Text::line( $value ),
							'validate_callback' => 'rest_validate_request_arg',
						),
					),
				),
			)
		);

		register_rest_route(
			self::NS,
			'/nodes/(?P<id>\d+)/move',
			array(
				'methods'             => \WP_REST_Server::CREATABLE,
				'callback'            => array( $this, 'move' ),
				'permission_callback' => array( $this, 'can_manage' ),
				'args'                => array(
					'id'        => self::id_arg(),
					'parent_id' => self::id_arg(),
					'before_id' => array(
						'type'    => array( 'integer', 'null' ),
						'minimum' => 1,
						'default' => null,
					),
				),
			)
		);

		register_rest_route(
			self::NS,
			'/archive/purge',
			array(
				'methods'             => \WP_REST_Server::CREATABLE,
				'callback'            => array( $this, 'purge' ),
				'permission_callback' => array( $this, 'can_manage' ),
				'args'                => array(
					'confirm' => array(
						'type'     => 'string',
						'required' => true,
					),
				),
			)
		);

		foreach ( array( 'archive', 'restore' ) as $action ) {
			register_rest_route(
				self::NS,
				'/nodes/(?P<id>\d+)/' . $action,
				array(
					'methods'             => \WP_REST_Server::CREATABLE,
					'callback'            => array( $this, $action ),
					'permission_callback' => array( $this, 'can_manage' ),
					'args'                => array( 'id' => self::id_arg() ),
				)
			);
		}
	}

	/**
	 * Очистка архива: удаляет архивное порциями; ответ содержит остаток, клиент повторяет вызов до нуля.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function purge( \WP_REST_Request $request ) {
		return self::respond( Store::purge_archive( (string) $request['confirm'] ) );
	}

	/**
	 * Новый узел в конце списка родителя.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function create( \WP_REST_Request $request ) {
		$title = (string) $request['title'];
		$check = self::check_line( $title, Store::TITLE_MAX, 'Название' );
		if ( is_wp_error( $check ) ) {
			return $check;
		}
		$node = Store::create( (int) $request['parent_id'], $title, get_current_user_id() );
		if ( is_wp_error( $node ) ) {
			return $node;
		}
		$response = rest_ensure_response( $node );
		$response->set_status( 201 );
		return $response;
	}

	/**
	 * Правка названия, статуса, метки, цвета проекта, группы, признака доски промтов, скрытия от клиентов, срока, оценки,
	 * категории проекта и признака «не показывать в календаре».
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function update( \WP_REST_Request $request ) {
		$fields = array();
		foreach ( array( 'title', 'status', 'flag', 'color', 'group_id', 'has_board', 'client_hidden', 'pinned', 'calendar_off' ) as $key ) {
			if ( null !== $request->get_param( $key ) ) {
				$fields[ $key ] = $request->get_param( $key );
			}
		}
		// Срок, оценку и категорию можно очистить: null в запросе — «убрать», отсутствие ключа — «не менять».
		foreach ( array( 'due_on', 'estimate_min', 'category_id' ) as $key ) {
			if ( $request->has_param( $key ) ) {
				$fields[ $key ] = $request->get_param( $key );
			}
		}
		if ( isset( $fields['title'] ) ) {
			$fields['title'] = (string) $fields['title'];
			$check           = self::check_line( $fields['title'], Store::TITLE_MAX, 'Название' );
			if ( is_wp_error( $check ) ) {
				return $check;
			}
		}
		return self::respond( Store::update( (int) $request['id'], $fields ) );
	}

	/**
	 * Перенос и порядок.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function move( \WP_REST_Request $request ) {
		$before = $request['before_id'];
		return self::respond(
			Store::move( (int) $request['id'], (int) $request['parent_id'], null === $before ? null : (int) $before )
		);
	}

	/**
	 * В архив.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function archive( \WP_REST_Request $request ) {
		return self::respond( Store::archive( (int) $request['id'] ) );
	}

	/**
	 * Из архива.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function restore( \WP_REST_Request $request ) {
		return self::respond( Store::restore( (int) $request['id'] ) );
	}

	/**
	 * Удаление из архива; для проекта нужно его название в confirm.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function delete( \WP_REST_Request $request ) {
		return self::respond( Store::delete( (int) $request['id'], (string) $request['confirm'] ) );
	}

	/**
	 * Схема строкового аргумента из списка значений.
	 *
	 * @param string[] $values Допустимые значения.
	 * @return array<string,mixed>
	 */
	private static function enum_arg( array $values ): array {
		return array(
			'type' => 'string',
			'enum' => $values,
		);
	}

	/**
	 * Ответ или ошибка.
	 *
	 * @param mixed $result Результат хранилища.
	 * @return \WP_REST_Response|\WP_Error
	 */
	private static function respond( $result ) {
		return is_wp_error( $result ) ? $result : rest_ensure_response( $result );
	}
}
