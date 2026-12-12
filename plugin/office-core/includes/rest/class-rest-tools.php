<?php
/**
 * REST: страницы-инструменты проекта.
 *
 * @package Office\Core
 */

namespace Office\Core\Rest;

use Office\Core\Step_Links;
use Office\Core\Tool_Pages\Html_Page;
use Office\Core\Tool_Pages\Wall_Page;
use Office\Core\Tools as Store;

defined( 'ABSPATH' ) || exit;

/**
 * GET /projects/{id}/tools, PATCH /projects/{id}/tools/{key}, GET и PATCH /projects/{id}/tools/{key}/values,
 * GET /projects/{id}/tools/{key}/export, POST /projects/{id}/tools/{key}/import. Всё только для office_manage: клиенту 403.
 * Запись в архивный проект — 409; страница не из реестра или выключенная в проекте — 404.
 */
final class Tools extends Base {

	private const KEY = '(?P<key>[a-z][a-z0-9-]{1,39})';

	/**
	 * Регистрирует маршруты.
	 */
	public function register(): void {
		$ids  = array( 'id' => self::id_arg() );
		$base = '/projects/(?P<id>\d+)/tools/' . self::KEY;

		register_rest_route(
			self::NS,
			'/projects/(?P<id>\d+)/tools',
			array(
				'args' => $ids,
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
						'type'     => array(
							'type'     => 'string',
							'required' => true,
							'enum'     => array( 'wall', 'goal-path', 'workouts', 'promo', 'concepts', 'google', 'html' ),
						),
						'title'    => array(
							'type'      => 'string',
							'default'   => '',
							'maxLength' => 100,
						),
						'icon'     => array(
							'type'      => 'string',
							'default'   => '',
							'maxLength' => 40,
						),
						'url'      => array(
							'type'      => 'string',
							'default'   => '',
							'maxLength' => 2000,
						),
						'html'     => array(
							'type'      => 'string',
							'default'   => '',
							'maxLength' => Html_Page::VALUE_MAX + 1024,
						),
						'filename' => array(
							'type'      => 'string',
							'default'   => '',
							'maxLength' => 160,
						),
						'persist'  => array(
							'type'    => 'boolean',
							'default' => false,
						),
					),
				),
			)
		);

		register_rest_route(
			self::NS,
			'/projects/(?P<id>\d+)/tabs-prefs',
			array(
				'args' => $ids,
				array(
					'methods'             => 'PATCH',
					'callback'            => array( $this, 'tabs_prefs' ),
					'permission_callback' => array( $this, 'can_manage' ),
					'args'                => array(
						'order' => array(
							'type'     => 'array',
							'items'    => array( 'type' => 'string' ),
							'maxItems' => 60,
						),
						'names' => array(
							'type'                 => 'object',
							'additionalProperties' => array(
								'type'      => 'string',
								'maxLength' => 100,
							),
						),
					),
				),
			)
		);

		register_rest_route(
			self::NS,
			$base,
			array(
				'args' => $ids,
				array(
					'methods'             => 'PATCH',
					'callback'            => array( $this, 'toggle' ),
					'permission_callback' => array( $this, 'can_manage' ),
					'args'                => array(
						'enabled' => array(
							'type'     => 'boolean',
							'required' => true,
						),
					),
				),
				array(
					'methods'             => \WP_REST_Server::DELETABLE,
					'callback'            => array( $this, 'delete_page' ),
					'permission_callback' => array( $this, 'can_manage' ),
				),
			)
		);

		register_rest_route(
			self::NS,
			$base . '/values',
			array(
				'args' => $ids,
				array(
					'methods'             => \WP_REST_Server::READABLE,
					'callback'            => array( $this, 'values' ),
					'permission_callback' => array( $this, 'can_manage' ),
				),
				array(
					'methods'             => 'PATCH',
					'callback'            => array( $this, 'write' ),
					'permission_callback' => array( $this, 'can_manage' ),
					'args'                => array(
						'values' => array(
							'type'                 => 'object',
							'required'             => true,
							'maxProperties'        => Store::BATCH_MAX,
							'additionalProperties' => array(
								'type'      => array( 'string', 'null' ),
								'maxLength' => max( Store::VALUE_MAX, Wall_Page::VALUE_MAX, Html_Page::VALUE_MAX ) * 2,
							),
						),
					),
				),
				array(
					'methods'             => \WP_REST_Server::DELETABLE,
					'callback'            => array( $this, 'clear' ),
					'permission_callback' => array( $this, 'can_manage' ),
				),
			)
		);

		register_rest_route(
			self::NS,
			'/projects/(?P<id>\d+)/tools/(?P<key>(?:goal-path|promo)(?:-[a-z0-9]{1,30})?)/planned',
			array(
				'methods'             => \WP_REST_Server::READABLE,
				'callback'            => function ( \WP_REST_Request $request ) {
					return $this->planned( $request, (string) $request['key'] );
				},
				'permission_callback' => array( $this, 'can_manage' ),
				'args'                => $ids,
			)
		);

		register_rest_route(
			self::NS,
			$base . '/export',
			array(
				'methods'             => \WP_REST_Server::READABLE,
				'callback'            => array( $this, 'export' ),
				'permission_callback' => array( $this, 'can_manage' ),
				'args'                => $ids,
			)
		);

		register_rest_route(
			self::NS,
			$base . '/import',
			array(
				'methods'             => \WP_REST_Server::CREATABLE,
				'callback'            => array( $this, 'import' ),
				'permission_callback' => array( $this, 'can_manage' ),
				'args'                => $ids + array(
					'markdown'  => array(
						'type'      => 'string',
						'required'  => true,
						'maxLength' => max( Store::IMPORT_MAX, Store::PAGE_CHARS ) * 2,
					),
					'apply'     => array(
						'type'    => 'boolean',
						'default' => false,
					),
					'overwrite' => array(
						'type'    => 'boolean',
						'default' => false,
					),
					'token'     => array(
						'type'      => 'string',
						'default'   => '',
						'maxLength' => 64,
					),
				),
			)
		);
	}

	/**
	 * Страницы реестра и какие включены в проекте.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	/**
	 * Создаёт новую вкладку-инструмент в проекте.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function create( \WP_REST_Request $request ) {
		$project = self::project_node( (int) $request['id'], true );
		if ( is_wp_error( $project ) ) {
			return $project;
		}
		$type    = (string) $request['type'];
		$initial = array();
		if ( 'google' === $type ) {
			$url = trim( (string) $request['url'] );
			if ( '' !== $url ) {
				$initial['cfg.url'] = $url;
			}
			$initial['cfg.mode'] = 'preview';
		} elseif ( 'html' === $type ) {
			$html = (string) $request['html'];
			if ( '' !== $html ) {
				$initial['page.html'] = $html;
			}
			$filename = trim( (string) $request['filename'] );
			if ( '' !== $filename ) {
				$initial['cfg.filename'] = $filename;
			}
			$initial['cfg.persist'] = ! empty( $request['persist'] ) ? '1' : '0';
		}
		$result = Store::create_page( $project['id'], $type, (string) $request['title'], (string) $request['icon'], get_current_user_id(), $initial );
		if ( is_wp_error( $result ) ) {
			return $result;
		}
		$res = rest_ensure_response( $result );
		$res->set_status( 201 );
		return $res;
	}

	/**
	 * Удаляет вкладку-инструмент и все её данные.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function delete_page( \WP_REST_Request $request ) {
		$inst = self::inst( $request, true );
		if ( is_wp_error( $inst ) ) {
			return $inst;
		}
		$result = Store::delete_page( $inst );
		return is_wp_error( $result ) ? $result : rest_ensure_response( $result );
	}

	public function index( \WP_REST_Request $request ) {
		$project = self::project_node( (int) $request['id'], false );
		return is_wp_error( $project ) ? $project : rest_ensure_response( Store::for_project( $project['id'] ) );
	}

	/**
	 * Включает или выключает страницу в проекте.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	/**
	 * Сохраняет порядок вкладок и переименования основных вкладок проекта.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function tabs_prefs( \WP_REST_Request $request ) {
		$project = self::project_node( (int) $request['id'], true );
		if ( is_wp_error( $project ) ) {
			return $project;
		}
		$order  = $request->has_param( 'order' ) ? (array) $request->get_param( 'order' ) : null;
		$names  = $request->has_param( 'names' ) ? (array) $request->get_param( 'names' ) : null;
		$result = Store::save_tab_prefs( $project['id'], $order, $names );
		return is_wp_error( $result ) ? $result : rest_ensure_response( $result );
	}

	public function toggle( \WP_REST_Request $request ) {
		$project = self::project_node( (int) $request['id'] );
		if ( is_wp_error( $project ) ) {
			return $project;
		}
		$result = Store::set_enabled( $project['id'], (string) $request['key'], (bool) $request['enabled'] );
		return is_wp_error( $result ) ? $result : rest_ensure_response( $result );
	}

	/**
	 * Значения страницы.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function values( \WP_REST_Request $request ) {
		$inst = self::inst( $request, false );
		return is_wp_error( $inst ) ? $inst : rest_ensure_response( Store::values( $inst ) );
	}

	/**
	 * Запись значений: ключ => строка или null (удалить).
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function write( \WP_REST_Request $request ) {
		$inst = self::inst( $request, true );
		if ( is_wp_error( $inst ) ) {
			return $inst;
		}
		$result = Store::write( $inst, (array) $request['values'], get_current_user_id() );
		return is_wp_error( $result ) ? $result : rest_ensure_response( $result );
	}

	/**
	 * Шаги «Пути к цели», которые текущий пользователь поставил в календарь.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @param string           $page    Ключ страницы.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function planned( \WP_REST_Request $request, string $page = Step_Links::PAGE ) {
		$project = self::project_node( (int) $request['id'], false );
		if ( is_wp_error( $project ) ) {
			return $project;
		}
		if ( ! Store::instance( $project['id'], $page ) ) {
			return self::not_found( 'Страница не включена в проекте. Обнови страницу.' );
		}
		return rest_ensure_response(
			array(
				'today' => \Office\Core\Calendar::today(),
				'steps' => (object) Step_Links::planned( get_current_user_id(), $project['id'], $page ),
			)
		);
	}

	/**
	 * Выгрузка в Markdown.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	/**
	 * Удаляет все значения страницы-инструмента.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function clear( \WP_REST_Request $request ) {
		$inst = self::inst( $request, true );
		if ( is_wp_error( $inst ) ) {
			return $inst;
		}
		$result = Store::clear( $inst );
		return is_wp_error( $result ) ? $result : rest_ensure_response( $result );
	}

	public function export( \WP_REST_Request $request ) {
		$inst = self::inst( $request, false );
		if ( is_wp_error( $inst ) ) {
			return $inst;
		}
		$project = self::project_node( $inst['project_id'], false );
		return is_wp_error( $project ) ? $project : rest_ensure_response( Store::export( $inst, $project ) );
	}

	/**
	 * Импорт Markdown: без apply — предпросмотр, с apply — запись.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function import( \WP_REST_Request $request ) {
		$apply = (bool) $request['apply'];
		$inst  = self::inst( $request, $apply );
		if ( is_wp_error( $inst ) ) {
			return $inst;
		}
		$result = Store::import( $inst, (string) $request['markdown'], $apply, (bool) $request['overwrite'], get_current_user_id(), (string) $request['token'] );
		return is_wp_error( $result ) ? $result : rest_ensure_response( $result );
	}

	/**
	 * Включённая страница проекта из запроса.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @param bool             $write   Нужна ли запись (архивный проект — 409).
	 * @return array{id:int,project_id:int,key:string,page:\Office\Core\Tool_Page}|\WP_Error
	 */
	private static function inst( \WP_REST_Request $request, bool $write ) {
		$project = self::project_node( (int) $request['id'], $write );
		if ( is_wp_error( $project ) ) {
			return $project;
		}
		$inst = Store::instance( $project['id'], (string) $request['key'] );
		return $inst ? $inst : self::not_found( 'Страница не включена в проекте. Обнови страницу.' );
	}
}
