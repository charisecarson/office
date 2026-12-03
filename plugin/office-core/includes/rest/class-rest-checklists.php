<?php
/**
 * REST: разделы единого чек-листа проекта и их пункты.
 *
 * @package Office\Core
 */

namespace Office\Core\Rest;

use Office\Core\Checklists as Store;
use Office\Core\Db;
use Office\Core\Text;

defined( 'ABSPATH' ) || exit;

/**
 * POST /checklists (раздел проекта, `task_id` привязывает к задаче), PATCH/DELETE /checklists/{id}, POST /checklist-items (в раздел
 * или в проект), PATCH/DELETE /checklist-items/{id}, POST /checklist-items/reorder, GET /nodes/{id}/checklists,
 * GET /projects/{id}/checklists, GET /checklists/active. Только команде: клиенту чек-листов нет (ТЗ, 11.6).
 */
final class Checklists extends Base {

	/**
	 * Регистрирует маршруты.
	 */
	public function register(): void {
		register_rest_route(
			self::NS,
			'/checklists',
			array(
				'methods'             => \WP_REST_Server::CREATABLE,
				'callback'            => array( $this, 'create' ),
				'permission_callback' => array( $this, 'can_manage' ),
				'args'                => array(
					'node_id' => self::id_arg(),
					'title'   => self::line_arg( Store::TITLE_MAX, false ),
				),
			)
		);

		register_rest_route(
			self::NS,
			'/checklists/active',
			array(
				'methods'             => \WP_REST_Server::READABLE,
				'callback'            => array( $this, 'active' ),
				'permission_callback' => array( $this, 'can_manage' ),
			)
		);

		register_rest_route(
			self::NS,
			'/checklists/(?P<id>\d+)',
			array(
				'args' => array( 'id' => self::id_arg() ),
				array(
					'methods'             => 'PATCH',
					'callback'            => array( $this, 'rename' ),
					'permission_callback' => array( $this, 'can_manage' ),
					'args'                => array(
						'title'   => self::line_arg( Store::TITLE_MAX, false ),
						'task_id' => array(
							'type'    => array( 'integer', 'null' ),
							'minimum' => 1,
						),
					),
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
			'/checklist-items',
			array(
				'methods'             => \WP_REST_Server::CREATABLE,
				'callback'            => array( $this, 'add_item' ),
				'permission_callback' => array( $this, 'can_manage' ),
				'args'                => array(
					'checklist_id' => array(
						'type'    => 'integer',
						'minimum' => 1,
					),
					'node_id'      => array(
						'type'    => 'integer',
						'minimum' => 1,
					),
					'text'         => self::line_arg( Store::TEXT_MAX, false ),
					'task_id'      => array(
						'type'    => 'integer',
						'minimum' => 1,
					),
				),
			)
		);

		register_rest_route(
			self::NS,
			'/checklist-items/reorder',
			array(
				'methods'             => \WP_REST_Server::CREATABLE,
				'callback'            => array( $this, 'reorder' ),
				'permission_callback' => array( $this, 'can_manage' ),
				'args'                => array(
					'checklist_id' => self::id_arg(),
					'ids'          => array(
						'type'     => 'array',
						'required' => true,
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
			'/checklist-items/(?P<id>\d+)',
			array(
				'args' => array( 'id' => self::id_arg() ),
				array(
					'methods'             => 'PATCH',
					'callback'            => array( $this, 'update_item' ),
					'permission_callback' => array( $this, 'can_manage' ),
					'args'                => array(
						'text'    => self::line_arg( Store::TEXT_MAX, false ),
						'done'    => array( 'type' => 'boolean' ),
						'task_id' => array(
							'type'    => array( 'integer', 'null' ),
							'minimum' => 1,
						),
					),
				),
				array(
					'methods'             => \WP_REST_Server::DELETABLE,
					'callback'            => array( $this, 'delete_item' ),
					'permission_callback' => array( $this, 'can_manage' ),
				),
			)
		);

		register_rest_route(
			self::NS,
			'/nodes/(?P<id>\d+)/checklists',
			array(
				'methods'             => \WP_REST_Server::READABLE,
				'callback'            => array( $this, 'for_node' ),
				'permission_callback' => array( $this, 'can_manage' ),
				'args'                => array( 'id' => self::id_arg() ),
			)
		);

		register_rest_route(
			self::NS,
			'/projects/(?P<id>\d+)/checklists',
			array(
				'methods'             => \WP_REST_Server::READABLE,
				'callback'            => array( $this, 'for_project' ),
				'permission_callback' => array( $this, 'can_manage' ),
				'args'                => array( 'id' => self::id_arg() ),
			)
		);
	}

	/**
	 * Разделы чек-листа проекта; у задачи и подзадачи её разделы идут первыми.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function for_node( \WP_REST_Request $request ) {
		$node = self::readable_node( (int) $request['id'] );
		if ( is_wp_error( $node ) ) {
			return $node;
		}
		return rest_ensure_response( Store::for_node( $node['id'] ) );
	}

	/**
	 * Разделы чек-листа проекта.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function for_project( \WP_REST_Request $request ) {
		$id = (int) $request['id'];
		if ( ! office_can_read_project( get_current_user_id(), $id ) ) {
			return self::not_found( 'Проект не найден.' );
		}
		return rest_ensure_response( Store::for_node( $id ) );
	}

	/**
	 * Разделы задач «В работе» и «Дедлайн» по всем проектам.
	 */
	public function active(): \WP_REST_Response {
		return rest_ensure_response( Store::active( get_current_user_id() ) );
	}

	/**
	 * Новый чек-лист.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function create( \WP_REST_Request $request ) {
		$title = $request->has_param( 'title' ) ? (string) $request['title'] : '';
		$title = '' === $title ? Store::DEFAULT : $title;
		$check = self::check_line( $title, Store::TITLE_MAX, 'Название' );
		if ( is_wp_error( $check ) ) {
			return $check;
		}
		$task = $request->has_param( 'task_id' ) ? (int) $request['task_id'] : null;
		$list = Store::create( (int) $request['node_id'], $title, $task );
		if ( is_wp_error( $list ) ) {
			return $list;
		}
		$response = rest_ensure_response( $list );
		$response->set_status( 201 );
		return $response;
	}

	/**
	 * Правка раздела: название у свободного, привязка к задаче (`task_id`, null — отвязать).
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function rename( \WP_REST_Request $request ) {
		$fields = array();
		if ( $request->has_param( 'title' ) ) {
			$fields['title'] = (string) $request['title'];
			$check           = self::check_line( $fields['title'], Store::TITLE_MAX, 'Название' );
			if ( is_wp_error( $check ) ) {
				return $check;
			}
		}
		if ( $request->has_param( 'task_id' ) ) {
			$fields['task_id'] = (int) $request['task_id'];
		}
		if ( ! $fields ) {
			return Db::bad( 'office_nothing', 'Нечего сохранять.' );
		}
		return self::respond( Store::update( (int) $request['id'], $fields ) );
	}

	/**
	 * Удаление раздела.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function delete( \WP_REST_Request $request ) {
		return self::respond( Store::delete( (int) $request['id'] ) );
	}

	/**
	 * Новый пункт: в раздел `checklist_id` или в проект `node_id` (первый свободный раздел проекта, при его отсутствии новый; см.
	 * Store::add_project_item()). Нужен ровно один из двух параметров.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function add_item( \WP_REST_Request $request ) {
		$text    = $request->has_param( 'text' ) ? (string) $request['text'] : '';
		$task_id = $request->has_param( 'task_id' ) ? (int) $request['task_id'] : null;
		if ( '' !== $text || null === $task_id ) {
			$check = self::check_line( $text, Store::TEXT_MAX, 'Пункт' );
			if ( is_wp_error( $check ) ) {
				return $check;
			}
		}
		$list_id = (int) $request->get_param( 'checklist_id' );
		$node_id = (int) $request->get_param( 'node_id' );
		if ( ( $list_id > 0 ) === ( $node_id > 0 ) ) {
			return Db::bad( 'office_bad_target', 'Укажи раздел или проект.' );
		}
		$item = $list_id ? Store::add_item( $list_id, $text, $task_id ) : Store::add_project_item( $node_id, $text, $task_id );
		if ( is_wp_error( $item ) ) {
			return $item;
		}
		$response = rest_ensure_response( $item );
		$response->set_status( 201 );
		return $response;
	}

	/**
	 * Правка пункта.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function update_item( \WP_REST_Request $request ) {
		$fields = array();
		if ( $request->has_param( 'text' ) ) {
			$fields['text'] = (string) $request['text'];
			$check          = self::check_line( $fields['text'], Store::TEXT_MAX, 'Пункт' );
			if ( is_wp_error( $check ) ) {
				return $check;
			}
		}
		if ( null !== $request->get_param( 'done' ) ) {
			$fields['done'] = (bool) $request['done'];
		}
		if ( $request->has_param( 'task_id' ) ) {
			$fields['task_id'] = (int) $request['task_id'];
		}
		return self::respond( Store::update_item( (int) $request['id'], $fields ) );
	}

	/**
	 * Удаление пункта.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function delete_item( \WP_REST_Request $request ) {
		return self::respond( Store::delete_item( (int) $request['id'] ) );
	}

	/**
	 * Порядок пунктов.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function reorder( \WP_REST_Request $request ) {
		return self::respond( Store::reorder_items( (int) $request['checklist_id'], (array) $request['ids'] ) );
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
