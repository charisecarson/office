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
		$uid = get_current_user_id();
		if ( ! self::rate_ok( $uid ) ) {
			return new \WP_Error( 'office_rate', 'Слишком много поисковых запросов. Подожди немного.', array( 'status' => 429 ) );
		}
		$result = Store::run( $uid, (string) $request['q'], (bool) $request['archive'], (int) $request['limit'] );
		return is_wp_error( $result ) ? $result : rest_ensure_response( $result );
	}

	/**
	 * Ограничивает частоту поисковых запросов на пользователя (защита от DoS).
	 *
	 * @param int $user_id Пользователь.
	 */
	private static function rate_ok( int $user_id ): bool {
		$key   = 'office_search_rate_' . $user_id;
		$state = get_transient( $key );
		$now   = time();
		if ( ! is_array( $state ) || $now - (int) ( $state['since'] ?? 0 ) >= MINUTE_IN_SECONDS ) {
			$state = array(
				'since' => $now,
				'n'     => 0,
			);
		}
		if ( $state['n'] >= Store::RATE_PER_MIN ) {
			return false;
		}
		++$state['n'];
		set_transient( $key, $state, MINUTE_IN_SECONDS );
		return true;
	}
}
