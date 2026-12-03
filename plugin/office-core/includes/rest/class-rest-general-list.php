<?php
/**
 * REST: «Заметки» (прежний «Общий список»).
 *
 * @package Office\Core
 */

namespace Office\Core\Rest;

use Office\Core\Db;
use Office\Core\General_List as Store;

defined( 'ABSPATH' ) || exit;

/**
 * GET и PATCH /general-list. Только office_manage: клиентам закрыто. PATCH меняет текст (с версией), название и «свёрнут» вместе или по отдельности.
 */
final class General_List extends Base {

	/**
	 * Регистрирует маршруты.
	 */
	public function register(): void {
		register_rest_route(
			self::NS,
			'/general-list',
			array(
				array(
					'methods'             => \WP_REST_Server::READABLE,
					'callback'            => array( $this, 'show' ),
					'permission_callback' => array( $this, 'can_manage' ),
				),
				array(
					'methods'             => 'PATCH',
					'callback'            => array( $this, 'update' ),
					'permission_callback' => array( $this, 'can_manage' ),
					'args'                => array(
						'content_html' => array(
							'type'      => 'string',
							'maxLength' => Store::MAX * 3,
						),
						'content_md'   => array(
							'type'      => 'string',
							'maxLength' => Store::MAX * 3,
							'default'   => '',
						),
						'updated_at'   => array(
							'type'   => array( 'string', 'null' ),
							'format' => 'date-time',
						),
						'title'        => array(
							'type'      => 'string',
							'maxLength' => 200,
						),
						'collapsed'    => array( 'type' => 'boolean' ),
					),
				),
			)
		);
	}

	/**
	 * Список.
	 *
	 * @return \WP_REST_Response
	 */
	public function show() {
		return rest_ensure_response( Store::get( get_current_user_id() ) );
	}

	/**
	 * Сохранение с версией клиента: если на сервере новее, 409 с текущим списком.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function update( \WP_REST_Request $request ) {
		$has = array_filter( array( 'content_html', 'title', 'collapsed' ), static fn( $k ) => $request->has_param( $k ) );
		if ( ! $has ) {
			return Db::bad( 'office_bad_request', 'Пришлите текст заметок (content_html), название (title) или состояние (collapsed).' );
		}
		$user = get_current_user_id();
		if ( ! $request->has_param( 'content_html' ) ) {
			$result = Store::set_view( $user, $request->has_param( 'title' ) ? (string) $request['title'] : null, $request->has_param( 'collapsed' ) ? (bool) $request['collapsed'] : null );
			return is_wp_error( $result ) ? $result : rest_ensure_response( $result );
		}
		$expected = $request->has_param( 'updated_at' ) ? $request['updated_at'] : null;
		if ( null !== $expected && null === Db::from_iso( $expected ) ) {
			return Db::bad( 'office_bad_version', 'Версия заметок указана неверно. Обнови страницу.' );
		}
		$result = Store::save( $user, (string) $request['content_html'], (string) $request['content_md'], $expected );
		if ( ! is_wp_error( $result ) && ( $request->has_param( 'title' ) || $request->has_param( 'collapsed' ) ) ) {
			$result = Store::set_view( $user, $request->has_param( 'title' ) ? (string) $request['title'] : null, $request->has_param( 'collapsed' ) ? (bool) $request['collapsed'] : null );
		}
		return is_wp_error( $result ) ? $result : rest_ensure_response( $result );
	}
}
