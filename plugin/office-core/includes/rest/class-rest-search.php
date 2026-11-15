<?php
/**
 * REST: поиск.
 *
 * @package Office\Core
 */

namespace Office\Core\Rest;

use Office\Core\Search as Store;

defined( 'ABSPATH' ) || exit;

/**
 * GET /search?q=&archive=&limit=.
 */
final class Search extends Base {

	/**
	 * Регистрирует маршруты.
	 */
	public function register(): void {
		register_rest_route(
			self::NS,
			'/search',
			array(
				'methods'             => \WP_REST_Server::READABLE,
				'callback'            => array( $this, 'search' ),
				'permission_callback' => array( $this, 'can_read' ),
				'args'                => array(
					'q'       => array(
						'type'      => 'string',
						'required'  => true,
						'maxLength' => Store::MAX_LENGTH * 4,
					),
					'archive' => array(
						'type'    => 'boolean',
						'default' => false,
					),
					'limit'   => array(
						'type'    => 'integer',
						'minimum' => 1,
						'maximum' => Store::MAX_LIMIT,
						'default' => Store::DEFAULT_LIMIT,
					),
				),
			)
		);
	}

	/**
	 * Поиск по правам текущего пользователя.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function search( \WP_REST_Request $request ) {
		$result = Store::run( get_current_user_id(), (string) $request['q'], (bool) $request['archive'], (int) $request['limit'] );
		return is_wp_error( $result ) ? $result : rest_ensure_response( $result );
	}
}
