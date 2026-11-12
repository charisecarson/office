<?php
/**
 * REST: настройки.
 *
 * @package Office\Core
 */

namespace Office\Core\Rest;

use Office\Core\Settings as Store;

defined( 'ABSPATH' ) || exit;

/**
 * GET/PATCH /settings.
 */
final class Settings extends Base {

	/**
	 * Регистрирует маршруты.
	 */
	public function register(): void {
		register_rest_route(
			self::NS,
			'/settings',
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
						'max_file_mb' => array(
							'type'              => 'integer',
							'required'          => true,
							'minimum'           => 1,
							'maximum'           => 10240,
							'validate_callback' => 'rest_validate_request_arg',
							'sanitize_callback' => 'rest_sanitize_request_arg',
						),
					),
				),
			)
		);

		register_rest_route(
			self::NS,
			'/settings/files-check',
			array(
				'methods'             => \WP_REST_Server::CREATABLE,
				'callback'            => array( $this, 'files_check' ),
				'permission_callback' => array( $this, 'can_manage' ),
			)
		);
	}

	/**
	 * Закрыт ли каталог файлов от прямых запросов.
	 */
	public function files_check(): \WP_REST_Response {
		return rest_ensure_response( \Office\Core\Files::check_protection() );
	}

	/**
	 * Текущие настройки.
	 */
	public function show(): \WP_REST_Response {
		return rest_ensure_response( Store::to_array() );
	}

	/**
	 * Сохранение лимита. Больше лимита хостинга — отказ с подсказкой.
	 *
	 * @param \WP_REST_Request $request Запрос.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function update( \WP_REST_Request $request ) {
		$mb   = (int) $request['max_file_mb'];
		$host = Store::host_limit_mb();
		if ( $mb > $host ) {
			return new \WP_Error(
				'office_over_host_limit',
				sprintf( 'Хостинг принимает файлы до %d МБ.', $host ),
				array( 'status' => 400 )
			);
		}
		Store::set_max_file_mb( $mb );
		return rest_ensure_response( Store::to_array() );
	}
}
