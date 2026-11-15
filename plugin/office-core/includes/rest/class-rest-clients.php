<?php
/**
 * REST: клиенты (доступ к проектам в режиме чтения).
 *
 * @package Office\Core
 */

namespace Office\Core\Rest;

use Office\Core\Clients as Store;
use Office\Core\Db;
use Office\Core\Text;

defined( 'ABSPATH' ) || exit;

/**
 * GET/POST /clients, PATCH/DELETE /clients/{id}. Только office_manage.
 */
final class Clients extends Base {

	/**
	 * Регистрирует маршруты.
	 */
	public function register(): void {
		$projects = array(
			'type'  => 'array',
			'items' => array(
				'type'    => 'integer',
				'minimum' => 1,
			),
		);
		$password = array(
			'type'      => 'string',
			'minLength' => Store::PASSWORD_MIN,
			'maxLength' => Store::PASSWORD_MAX,
		);

		register_rest_route(
			self::NS,
			'/clients',
			array(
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
						'login'    => array(
							'type'      => 'string',
							'required'  => true,
							'minLength' => Store::LOGIN_MIN,
							'maxLength' => Store::LOGIN_MAX,
						),
						'email'    => array(
							'type'      => 'string',
							'required'  => true,
							'maxLength' => 100,
						),
						'name'     => array(
							'type'      => 'string',
							'default'   => '',
							'maxLength' => Store::NAME_MAX * 2,
						),
						'password' => $password + array( 'required' => true ),
						'projects' => $projects + array( 'default' => array() ),
					),
				),
			)
		);

		register_rest_route(
			self::NS,
			'/clients/(?P<id>\d+)',
			array(
				'args' => array( 'id' => self::id_arg() ),
				array(
					'methods'             => 'PATCH',
					'callback'            => array( $this, 'update' ),
					'permission_callback' => array( $this, 'can_manage' ),
					'args'                => array(
						'password' => $password,
						'projects' => $projects,
						'mail'     => array( 'type' => 'boolean' ),
					),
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
	 * Список клиентов с их проектами.
	 */
	public function index(): \WP_REST_Response {
		return rest_ensure_response( Store::all() );
	}

	/**
	 * Новый клиент.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function create( \WP_REST_Request $request ) {
		$client = Store::create(
			(string) $request['login'],
			(string) $request['email'],
			Text::line( (string) $request['name'] ),
			(string) $request['password'],
			(array) $request['projects']
		);
		if ( is_wp_error( $client ) ) {
			return $client;
		}
		$response = rest_ensure_response( $client );
		$response->set_status( 201 );
		return $response;
	}

	/**
	 * Проекты, пароль и письма об ответах клиента.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function update( \WP_REST_Request $request ) {
		$id = (int) $request['id'];
		if ( ! Store::get( $id ) ) {
			return self::not_found( 'Клиент не найден. Обнови страницу.' );
		}
		if ( null === $request->get_param( 'projects' ) && null === $request->get_param( 'password' ) && null === $request->get_param( 'mail' ) ) {
			return Db::bad( 'office_nothing', 'Нечего сохранять.' );
		}
		if ( null !== $request->get_param( 'projects' ) ) {
			$done = Store::set_projects( $id, (array) $request['projects'] );
			if ( is_wp_error( $done ) ) {
				return $done;
			}
		}
		if ( null !== $request->get_param( 'mail' ) ) {
			update_user_meta( $id, \Office\Core\Comment_Mail::META_CLIENT, $request['mail'] ? '1' : '0' );
		}
		if ( null !== $request->get_param( 'password' ) ) {
			$done = Store::set_password( $id, (string) $request['password'] );
			if ( is_wp_error( $done ) ) {
				return $done;
			}
		}
		return rest_ensure_response( Store::get( $id ) );
	}

	/**
	 * Удаление клиента.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function delete( \WP_REST_Request $request ) {
		$result = Store::delete( (int) $request['id'] );
		return is_wp_error( $result ) ? $result : rest_ensure_response( $result );
	}
}
