<?php
/**
 * REST: страницы «Стена» (поля, карточки, настройки).
 *
 * @package Office\Core
 */

namespace Office\Core\Rest;

use Office\Core\Tool_Pages\Wall_Page;
use Office\Core\Tool_Wall as Wall_Store;
use Office\Core\Tools as Store;

defined( 'ABSPATH' ) || exit;

/**
 * Всё под /projects/{id}/tools/{wall|wall-2}/wall: GET (страница целиком), PATCH settings, POST fields, PATCH и DELETE fields/{id},
 * PUT order/fields, POST cards, PATCH и DELETE cards/{id}, PUT order/cards. Только office_manage: клиенту 403. Запись в архивный проект —
 * 409; страница не включена в проекте — 404. Смена типа и удаление поля, при которых у карточек пропадают значения, без confirm
 * отвечают 409 office_wall_confirm с числом карточек (data.affected). Пределы и значения проверяет страница (Wall_Page).
 */
final class Tool_Wall extends Base {

	private const KEY = '(?P<key>[a-z][a-z0-9-]{1,39})';
	private const FID = '(?P<fid>[a-z0-9]{4,16})';
	private const CID = '(?P<cid>[a-z0-9]{4,16})';

	/**
	 * Регистрирует маршруты.
	 */
	public function register(): void {
		add_filter( 'rest_json_encode_options', array( self::class, 'json_options' ), 10, 2 );
		$ids  = array( 'id' => self::id_arg() );
		$base = '/projects/(?P<id>\d+)/tools/' . self::KEY . '/wall';

		$this->route( $base, 'GET', 'state', $ids );
		$this->route(
			$base . '/settings',
			'PATCH',
			'settings',
			$ids + array(
				'title' => array( 'type' => array( 'string', 'null' ), 'maxLength' => 400 ),
				'tab'   => array( 'type' => array( 'string', 'null' ), 'maxLength' => 200 ),
				'icon'  => array( 'type' => array( 'string', 'null' ), 'maxLength' => 40 ),
				'group' => array( 'type' => array( 'string', 'null' ), 'maxLength' => 40 ),
			)
		);

		$field = $ids + array(
			'name'    => array( 'type' => 'string', 'maxLength' => 400 ),
			'type'    => array( 'type' => 'string', 'maxLength' => 20 ),
			'filter'  => array( 'type' => 'boolean' ),
			'card'    => array( 'type' => 'boolean' ),
			'options' => array(
				'type'     => 'array',
				'maxItems' => Wall_Page::OPTIONS_MAX,
				'items'    => array( 'type' => 'object' ),
			),
		);
		$this->route( $base . '/fields', 'POST', 'add_field', $field );
		$this->route( $base . '/fields/' . self::FID, 'PATCH', 'update_field', $field + array( 'confirm' => array( 'type' => 'boolean', 'default' => false ) ) );
		$this->route( $base . '/fields/' . self::FID, 'DELETE', 'delete_field', $ids + array( 'confirm' => array( 'type' => 'boolean', 'default' => false ) ) );
		$this->route(
			$base . '/order/fields',
			'PUT',
			'order_fields',
			$ids + array(
				'ids' => array(
					'type'     => 'array',
					'required' => true,
					'maxItems' => Wall_Page::FIELDS_MAX,
					'items'    => array( 'type' => 'string', 'maxLength' => 16 ),
				),
			)
		);

		$card = $ids + array(
			'title'  => array( 'type' => 'string', 'maxLength' => 600 ),
			'fav'    => array( 'type' => 'boolean' ),
			'pin'    => array( 'type' => 'boolean' ),
			'values' => array(
				'type'          => 'object',
				'maxProperties' => Wall_Page::FIELDS_MAX,
			),
		);
		$this->route( $base . '/cards', 'POST', 'add_card', $card );
		$this->route( $base . '/cards/' . self::CID, 'PATCH', 'update_card', $card );
		$this->route( $base . '/cards/' . self::CID, 'DELETE', 'delete_card', $ids );
		$this->route(
			$base . '/order/cards',
			'PUT',
			'order_cards',
			$ids + array(
				'ids' => array(
					'type'     => 'array',
					'required' => true,
					'maxItems' => Wall_Page::CARDS_MAX,
					'items'    => array( 'type' => 'string', 'maxLength' => 16 ),
				),
			)
		);
	}

	/**
	 * Ответы «Стены» отдаются без \\uXXXX-экранирования кириллицы: страница на 500 карточек иначе весит вдвое больше (формат JSON тот же).
	 *
	 * @param int              $options Параметры json_encode.
	 * @param \WP_REST_Request $request Запрос.
	 */
	public static function json_options( int $options, $request ): int {
		$route = $request instanceof \WP_REST_Request ? $request->get_route() : '';
		return 1 === preg_match( '#^/' . self::NS . '/projects/\d+/tools/[a-z][a-z0-9-]{1,39}/wall(?:/|$)#', $route ) ? $options | JSON_UNESCAPED_UNICODE : $options;
	}

	/**
	 * Регистрирует один маршрут.
	 *
	 * @param string              $path   Путь.
	 * @param string              $method Метод.
	 * @param string              $name   Метод класса.
	 * @param array<string,mixed> $args   Аргументы.
	 */
	private function route( string $path, string $method, string $name, array $args ): void {
		register_rest_route(
			self::NS,
			$path,
			array(
				'methods'             => $method,
				'callback'            => array( $this, $name ),
				'permission_callback' => array( $this, 'can_manage' ),
				'args'                => $args,
			)
		);
	}

	/**
	 * Включённая страница проекта из запроса.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @param bool             $write   Нужна ли запись (архивный проект — 409).
	 * @return array{id:int,project_id:int,key:string,page:\Office\Core\Tool_Page}|\WP_Error
	 */
	private static function inst( \WP_REST_Request $request, bool $write ) {
		if ( ! in_array( (string) $request['key'], Wall_Page::KEYS, true ) ) {
			return self::not_found( 'Такой страницы нет. Обнови страницу.' );
		}
		$project = self::project_node( (int) $request['id'], $write );
		if ( is_wp_error( $project ) ) {
			return $project;
		}
		$inst = Store::instance( $project['id'], (string) $request['key'] );
		return $inst ? $inst : self::not_found( 'Страница не включена в проекте. Обнови страницу.' );
	}

	/**
	 * Тело запроса: только перечисленные поля (в том числе null и пустые), без параметров маршрута.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @param list<string>     $names   Нужные поля.
	 * @return array<string,mixed>
	 */
	private static function body( \WP_REST_Request $request, array $names ): array {
		$params = $request->get_json_params();
		if ( ! is_array( $params ) ) {
			$params = $request->get_body_params();
		}
		return array_intersect_key( (array) $params, array_flip( $names ) );
	}

	/**
	 * Ответ.
	 *
	 * @param mixed $result Результат или ошибка.
	 * @return \WP_REST_Response|\WP_Error
	 */
	private static function reply( $result ) {
		return is_wp_error( $result ) ? $result : rest_ensure_response( $result );
	}

	/**
	 * Страница целиком.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function state( \WP_REST_Request $request ) {
		$inst = self::inst( $request, false );
		return is_wp_error( $inst ) ? $inst : rest_ensure_response( Wall_Store::state( $inst ) );
	}

	/**
	 * Настройки.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function settings( \WP_REST_Request $request ) {
		$inst = self::inst( $request, true );
		return is_wp_error( $inst ) ? $inst : self::reply( Wall_Store::save_settings( $inst, self::body( $request, array( 'title', 'tab', 'icon', 'group' ) ), get_current_user_id() ) );
	}

	/**
	 * Новое поле.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function add_field( \WP_REST_Request $request ) {
		$inst = self::inst( $request, true );
		return is_wp_error( $inst ) ? $inst : self::reply( Wall_Store::add_field( $inst, self::body( $request, array( 'name', 'type', 'filter', 'card', 'options' ) ), get_current_user_id() ) );
	}

	/**
	 * Правка поля.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function update_field( \WP_REST_Request $request ) {
		$inst = self::inst( $request, true );
		return is_wp_error( $inst ) ? $inst : self::reply( Wall_Store::update_field( $inst, (string) $request['fid'], self::body( $request, array( 'name', 'type', 'filter', 'card', 'options' ) ), (bool) $request['confirm'], get_current_user_id() ) );
	}

	/**
	 * Удаление поля.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function delete_field( \WP_REST_Request $request ) {
		$inst = self::inst( $request, true );
		return is_wp_error( $inst ) ? $inst : self::reply( Wall_Store::delete_field( $inst, (string) $request['fid'], (bool) $request['confirm'], get_current_user_id() ) );
	}

	/**
	 * Порядок полей.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function order_fields( \WP_REST_Request $request ) {
		$inst = self::inst( $request, true );
		return is_wp_error( $inst ) ? $inst : self::reply( Wall_Store::order_fields( $inst, (array) $request['ids'], get_current_user_id() ) );
	}

	/**
	 * Новая карточка.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function add_card( \WP_REST_Request $request ) {
		$inst = self::inst( $request, true );
		return is_wp_error( $inst ) ? $inst : self::reply( Wall_Store::add_card( $inst, self::body( $request, array( 'title', 'fav', 'pin', 'values' ) ), get_current_user_id() ) );
	}

	/**
	 * Правка карточки.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function update_card( \WP_REST_Request $request ) {
		$inst = self::inst( $request, true );
		return is_wp_error( $inst ) ? $inst : self::reply( Wall_Store::update_card( $inst, (string) $request['cid'], self::body( $request, array( 'title', 'fav', 'pin', 'values' ) ), get_current_user_id() ) );
	}

	/**
	 * Удаление карточки.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function delete_card( \WP_REST_Request $request ) {
		$inst = self::inst( $request, true );
		return is_wp_error( $inst ) ? $inst : self::reply( Wall_Store::delete_card( $inst, (string) $request['cid'], get_current_user_id() ) );
	}

	/**
	 * Порядок карточек.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function order_cards( \WP_REST_Request $request ) {
		$inst = self::inst( $request, true );
		return is_wp_error( $inst ) ? $inst : self::reply( Wall_Store::order_cards( $inst, (array) $request['ids'], get_current_user_id() ) );
	}
}
